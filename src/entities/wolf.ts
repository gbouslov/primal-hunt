import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { bakeTint, loft, makeTube, updateTube, type Station } from './mammoth-geo';
import { addEyeCatch, addRuff, makeCoat, slimLeg, type Critter, type FaunaThreat } from './quadruped';
import type { DeathPosable } from './quadruped-gait';

// Ice-age grey wolf — ~0.85 m at the shoulder. Same conventions as Mammoth/Deer:
// origin at ground between the feet, +Z forward, Group-hierarchy articulation.
const TORSO: Station[] = [
  { z: 0.70, y: 0.62, rx: 0.08, ry: 0.12 },
  { z: 0.55, y: 0.63, rx: 0.13, ry: 0.20 },
  { z: 0.25, y: 0.64, rx: 0.145, ry: 0.22 }, // withers ~0.86 m, deep narrow chest
  { z: -0.15, y: 0.60, rx: 0.125, ry: 0.18 },
  { z: -0.45, y: 0.58, rx: 0.11, ry: 0.16 },
  { z: -0.62, y: 0.57, rx: 0.06, ry: 0.10 },
];
const HEAD: Station[] = [ // local to head pivot, skull tapering to the nose
  { z: -0.08, y: 0.00, rx: 0.09, ry: 0.11 },
  { z: 0.05, y: 0.06, rx: 0.105, ry: 0.12 },
  { z: 0.18, y: 0.05, rx: 0.085, ry: 0.095 },
  { z: 0.30, y: 0.00, rx: 0.05, ry: 0.055 },
  { z: 0.40, y: -0.02, rx: 0.032, ry: 0.035 },
];
const HEAD_PIVOT = new THREE.Vector3(0, 0.70, 0.62);
const TAIL = [
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0, -0.10, -0.26),
  new THREE.Vector3(0, -0.26, -0.48),
  new THREE.Vector3(0, -0.40, -0.62),
];
// Bushy brush tail: swells thick through the middle, tapers to a dark tip.
const tailRadius = (t: number): number => 0.05 + 0.055 * Math.sin(Math.PI * Math.min(t * 1.1, 1));

interface LegCfg { x: number; z: number; up: number; lo: number; tph: number; rph: number }
const LEGS: LegCfg[] = [ // tph = trot (diagonal pairs), rph = bound-ish run
  { x: 0.11, z: 0.45, up: 0.30, lo: 0.34, tph: 0, rph: 0 },
  { x: -0.11, z: 0.45, up: 0.30, lo: 0.34, tph: Math.PI, rph: 0.3 },
  { x: 0.12, z: -0.42, up: 0.32, lo: 0.30, tph: Math.PI, rph: Math.PI },
  { x: -0.12, z: -0.42, up: 0.32, lo: 0.30, tph: 0, rph: Math.PI + 0.3 },
];
const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;

export class Wolf implements DeathPosable {
  static readonly HEIGHT = 0.85;
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private tail = new THREE.Group();
  private mane = new THREE.Group(); // mane+shoulder ruff pivot; gets a tiny lag rotation
  private torso: THREE.Mesh;
  private legs: { root: THREE.Group; lower: THREE.Group; cfg: LegCfg }[] = [];
  private phase = 0;
  private creep = 0;
  private flinchY = 0; // additive head jerk on a live hit
  // Mane secondary sway: a tiny lagged pitch so the ruff lags the body arch on the lope.
  private maneLagX = 0; // lagged mane pitch offset
  private maneVelX = 0; // spring velocity

  constructor() {
    const coat = makeCoat(8012, '#6e6a64', ['#8a857c', '#55514b', '#9c978d', '#3f3c37']);
    this.group.add(this.body);
    const torsoGeo = loft(TORSO, 24, 24, 3, 2);
    bakeTint(torsoGeo, (x, y, z, c) => { // agouti: dark saddle, grey flanks, cream underside
      const under = sstep(0.52 - y, 0, 0.16);
      const saddle = sstep(y, 0.66, 0.8) * (1 - sstep(Math.abs(x), 0.05, 0.14))
        * sstep(z, -0.6, -0.2) * (1 - sstep(z, 0.3, 0.6));
      c.setRGB(1 + 0.38 * under, 1 + 0.35 * under, 1 + 0.24 * under);
      c.multiplyScalar(1 - 0.38 * saddle * (1 - under));
    });
    this.torso = this.add(torsoGeo, coat, this.body);
    // Neck ruff + shoulder mantle: WIDE across the shoulders, shallow front-back, so
    // it reads as a thick predator cape — not a pom-pom ball stuck on the neck.
    // maneGroup lets us add a tiny secondary pitch lag without moving all body children.
    this.body.add(this.mane);
    addRuff(this.mane, 0, 0.60, 0.34, 0.26, 0.20, 0.17, ['#4a463f', '#5e5a52', '#787268']);
    addRuff(this.mane, 0, 0.66, 0.10, 0.20, 0.15, 0.18, ['#48443d', '#5b574f']); // shoulder cape
    this.head.position.copy(HEAD_PIVOT);
    this.body.add(this.head);
    const headGeo = loft(HEAD, 18, 14, 2, 1, 0.01);
    bakeTint(headGeo, (_x, y, z, c) => { // cream jaw/cheek, slightly dark crown
      const jaw = sstep(-y, 0.02, 0.09) * sstep(z, 0.0, 0.3);
      c.setScalar((1 + 0.28 * jaw) * (1 - 0.14 * sstep(y, 0.06, 0.13)));
    });
    this.add(headGeo, coat, this.head);
    const earGeo = new THREE.ConeGeometry(0.045, 0.12, 6);
    bakeTint(earGeo, (_x, y, _z, c) => c.setScalar(1 - 0.4 * sstep(y, 0.0, 0.06))); // dark tips
    const eyeGeo = new THREE.SphereGeometry(0.022, 8, 6);
    const eyeMat = new THREE.MeshStandardMaterial({ // amber, faint glow for dusk menace
      color: 0xd8a93b, roughness: 0.2, emissive: 0x8a5e12, emissiveIntensity: 0.35,
    });
    for (const side of [1, -1]) {
      const ear = new THREE.Mesh(earGeo, coat);
      ear.position.set(0.065 * side, 0.16, 0.0);
      ear.rotation.z = -0.25 * side;
      this.head.add(ear);
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(0.055 * side, 0.07, 0.16);
      addEyeCatch(eye, 0.022);
      this.head.add(eye);
    }
    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0x0c0a09, roughness: 0.35 }),
    );
    nose.position.set(0, -0.015, 0.41);
    this.head.add(nose);
    this.tail.position.set(0, 0.58, -0.58);
    this.body.add(this.tail);
    const tailGeo = makeTube(8, 6, 1, 1);
    updateTube(tailGeo, new THREE.CatmullRomCurve3(TAIL), tailRadius);
    bakeTint(tailGeo, (_x, y, _z, c) => c.setScalar(1 - 0.5 * sstep(-y, 0.22, 0.38))); // dark tip
    this.add(tailGeo, coat, this.tail);
    for (const cfg of LEGS) {
      const root = new THREE.Group();
      root.position.set(cfg.x, 0.62, cfg.z);
      this.group.add(root);
      this.add(slimLeg(0.052, 0.035, cfg.up, true), coat, root);
      const lower = new THREE.Group();
      lower.position.y = -cfg.up;
      root.add(lower);
      const loGeo = slimLeg(0.032, 0.024, cfg.lo, false);
      bakeTint(loGeo, (_x, _y, _z, c) => c.setScalar(1.12)); // pale lower legs
      this.add(loGeo, coat, lower);
      this.legs.push({ root, lower, cfg });
    }
  }

  private add(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D): THREE.Mesh {
    if (!g.attributes.color) bakeTint(g, () => {}); // coat needs vertex colors
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /**
   * Wolf gait: WALK → LOPE (diagonal couplets) with a flexing SPINE — the back
   * visibly arches on the gather and extends on the reach, the signature lope read.
   * creep01 sinks the body low with a level, forward predatory head for the stalk.
   * @param speed01 0 idle, ~0.3 trot/walk, 1 full lope.
   * @param creep01 1 = stalking slink: body low, head level/forward, slow careful steps.
   */
  update(dt: number, time: number, speed01: number, creep01 = 0): void {
    const s = clamp(speed01, 0, 1);
    const move = sstep(s, 0.02, 0.1);
    const run = sstep(s, 0.45, 0.85);
    this.creep += (clamp(creep01, 0, 1) - this.creep) * Math.min(1, dt * 4);
    const cr = this.creep;
    this.flinchY *= Math.max(0, 1 - dt * 8);
    this.phase += dt * Math.PI * 2 * (2 + 1.7 * run) * (1 - 0.55 * cr) * move;
    const ph = this.phase;

    const swing = move * (0.5 + 0.45 * run) * (1 - 0.45 * cr);
    const knee = move * (0.8 + 0.5 * run) * (1 - 0.4 * cr);
    for (const leg of this.legs) {
      const p = ph + leg.cfg.tph + (leg.cfg.rph - leg.cfg.tph) * run;
      leg.root.rotation.x = -Math.sin(p) * swing;
      leg.lower.rotation.x = Math.max(0, Math.cos(p)) * knee
        + run * 0.45 * Math.max(0, -Math.sin(p)); // deep tuck on the gather
    }

    const breathe = 1 + 0.018 * Math.sin(time * 1.5) * (1 - 0.6 * move);
    this.torso.scale.set(breathe, breathe, 1);
    // SPINE FLEX: the lope bound rises on the reach, and the back pitches between
    // arched (gather) and extended (reach) — torso.scale.z stretches with it.
    const bound = run * 0.12 * Math.max(0, Math.sin(ph + 0.5));
    this.body.position.y = -0.17 * cr + move * 0.015 * Math.sin(ph * 2) * (1 - run) + bound;
    const bodyPitchTarget = 0.06 * cr + run * 0.22 * Math.sin(ph + 1.4); // arch ↔ extend
    this.body.rotation.x = bodyPitchTarget;
    this.torso.scale.z = 1 + run * 0.05 * Math.sin(ph + 1.4); // spine stretch/compress
    // Mane secondary sway: underdamped spring lags ~60 ms behind the body pitch.
    // At the lope, fast arch/extend creates 1–2° overshoot ringing — reads as fur mass.
    const maneErr = bodyPitchTarget - this.maneLagX;
    this.maneVelX += (maneErr * 120 - this.maneVelX * 16) * dt;
    this.maneLagX = clamp(this.maneLagX + this.maneVelX * dt, bodyPitchTarget - 0.05, bodyPitchTarget + 0.05);
    // Mane counter-pitches relative to body: positive body pitch (arch) → mane lags behind = slight negative offset
    this.mane.rotation.x = this.maneLagX - bodyPitchTarget; // pure lag delta, not absolute
    // Predatory low head when stalking; head bobs gently scanning at rest.
    this.head.rotation.x = 0.42 * cr - 0.1 * run + (1 - move) * 0.05 * Math.sin(time * 0.6);
    this.head.rotation.y = (1 - move) * 0.15 * Math.sin(time * 0.43 + 1) + this.flinchY;
    this.tail.rotation.x = -0.2 - 0.55 * cr + 0.5 * run;
    this.tail.rotation.z = 0.18 * Math.sin(time * 2.3) * (1 - cr);
  }

  /** Carcass fold: legs collapse, body slumps, head lolls — a downed wolf on its flank. */
  poseDeath(collapse: number, kick: number, sideSign: number): void {
    this.body.position.y = -0.1 * collapse;
    this.body.rotation.set(0, 0, 0);
    this.torso.scale.z = 1;
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      const hind = leg.cfg.z < 0;
      const fold = (hind ? 1.4 : -1.1) * collapse;
      const twitch = i === (sideSign > 0 ? 0 : 2) ? kick * 0.8 : 0;
      leg.root.rotation.x = fold + twitch;
      leg.lower.rotation.x = (hind ? 1.5 : 1.2) * collapse + Math.abs(twitch) * 0.5;
      leg.root.rotation.z = leg.cfg.x > 0 ? 0.2 * collapse : -0.2 * collapse;
    }
    this.head.rotation.x = 0.5 * collapse;
    this.head.rotation.y = 0.6 * collapse * sideSign + kick * 0.3 * sideSign;
    this.tail.rotation.x = -0.2 + 0.3 * collapse;
  }

  /** Live non-lethal hit: a quick head jerk away from the impact. */
  poseFlinch(amt: number, dirLocalX: number): void {
    this.flinchY = -Math.sign(dirLocalX || 1) * amt * 0.28;
  }
}

let meatGeo: THREE.BufferGeometry | null = null;
let meatMat: THREE.MeshStandardMaterial | null = null;

/** Bloody meat chunk gripped in a scavenger's jaws (cheap shared geo/mat). Caller
 *  positions it at jaw height on the wolf group and toggles .visible on hasMeat. */
export function makeMeatChunk(): THREE.Mesh {
  if (!meatGeo) {
    const g = new THREE.IcosahedronGeometry(0.11, 1); // lumpy, irregular
    const p = g.attributes.position as THREE.BufferAttribute;
    const rng = mulberry32(7711);
    for (let i = 0; i < p.count; i++) {
      const s = 0.7 + rng() * 0.6;
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * 0.7 * s, p.getZ(i) * 1.35 * s); // stretched gobbet
    }
    g.computeVertexNormals();
    meatGeo = g;
    meatMat = new THREE.MeshStandardMaterial({
      color: 0x7a1f1c, roughness: 0.55, metalness: 0,
      emissive: 0x3a0806, emissiveIntensity: 0.25, // wet sheen reads at dusk
    });
  }
  const m = new THREE.Mesh(meatGeo, meatMat!);
  m.castShadow = true;
  m.visible = false;
  return m;
}

export interface WolfSim extends Critter {
  flank: number; // signed flank-arc preference, fixed per wolf
  lungeCd: number;
  creep01: number;
  hasMeat: boolean; // carrying a stolen chunk back to the den
}
export interface DeerInfo { x: number; z: number; hp: number; alive: boolean }
/** A butcherable carcass the pack will try to scavenge (player's or wolf's own kill). */
export interface CarcassInfo {
  id: string; // session/orchestrator butcher key, echoed back on the steal event
  x: number; z: number;
  defended: boolean; // a player is close and facing it — wolves hesitate
}
export interface PackCtx {
  wolves: WolfSim[];
  home: { x: number; z: number }; // roam-loop center (den, drifting when hungry)
  deer: DeerInfo[];
  players: FaunaThreat[];
  charge: { x: number; z: number } | null; // nearest charging mammoth, if any
  carcass: CarcassInfo | null; // nearest scavengeable carcass, if any
  onBiteDeer(wolfIdx: number, deerIdx: number): void;
  onBitePlayer(wolfIdx: number, target: FaunaThreat): void;
  /** A wolf reached an undefended carcass and tore a chunk free. */
  onStealMeat(wolfIdx: number, carcass: CarcassInfo): void;
}

/**
 * Pack AI: ROAM territory loop; STALK (creep + flank arcs) anything within
 * 60 m; CHASE the weakest/nearest deer (they hunt the same prey as the
 * player); CIRCLE players at 12-18 m and LUNGE-bite individually from behind
 * (>120° off the view dir). Pack courage = f(alive count, player hp). Routs
 * when 2+ wolves die or a mammoth charges nearby. FEED is entered by fauna.ts.
 */
export function stepWolfPack(ctx: PackCtx, dt: number, time: number): void {
  const ws = ctx.wolves;
  let aliveN = 0, cx = 0, cz = 0;
  for (const w of ws) if (w.mode !== 'DEAD') { aliveN++; cx += w.x; cz += w.z; }
  if (aliveN > 0) { cx /= aliveN; cz /= aliveN; }
  const dead = ws.length - aliveN;
  let prey = -1, best = Infinity; // weakest, then nearest, live deer in range
  for (let i = 0; i < ctx.deer.length; i++) {
    const d = ctx.deer[i];
    if (!d.alive) continue;
    const dist = Math.hypot(d.x - cx, d.z - cz);
    if (dist > 60) continue;
    const score = d.hp * 2 + dist;
    if (score < best) { best = score; prey = i; }
  }
  let pl: FaunaThreat | null = null, pld = Infinity;
  for (const t of ctx.players) {
    const dd = Math.hypot(t.x - cx, t.z - cz);
    if (dd < pld) { pld = dd; pl = t; }
  }
  if (pld > 60) pl = null;
  const courage = dead >= 2 ? 0 : aliveN / ws.length + (pl?.hp !== undefined && pl.hp < 40 ? 0.25 : 0);

  // Scavenge pull: a carcass within ~120 m draws the pack off other intents
  // (the famous wolves-steal-your-kill beat). A DEFENDED carcass (player close +
  // facing) makes them hesitate — converge but never close inside the bristle ring.
  const carc = ctx.carcass;
  const carcD = carc ? Math.hypot(carc.x - cx, carc.z - cz) : Infinity;
  const wantSteal = !!carc && carcD < 120 && dead < 2;

  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (w.mode === 'DEAD') continue;
    w.modeT += dt;
    w.lungeCd = Math.max(0, w.lungeCd - dt);
    w.cd -= dt;
    w.dirX = 0; w.dirZ = 0; w.target01 = 0; w.turn = 2.6;
    let creep = 0;
    if (ctx.charge && w.mode !== 'FLEE') { // stampede overrides everything
      const dc = Math.hypot(w.x - ctx.charge.x, w.z - ctx.charge.z);
      if (dc < 45) {
        w.mode = 'FLEE'; w.cd = 8;
        w.fleeX = (w.x - ctx.charge.x) / Math.max(dc, 1e-3);
        w.fleeZ = (w.z - ctx.charge.z) / Math.max(dc, 1e-3);
      }
    }
    if (dead >= 2 && pl && w.mode !== 'FLEE') { // routed pack avoids players
      const dp = Math.hypot(pl.x - w.x, pl.z - w.z);
      if (dp < 30) {
        w.mode = 'FLEE'; w.cd = 12;
        w.fleeX = (w.x - pl.x) / Math.max(dp, 1e-3);
        w.fleeZ = (w.z - pl.z) / Math.max(dp, 1e-3);
      }
    }
    // Carrying a stolen chunk: bolt for the den, drop it there, then ROAM.
    if (w.hasMeat && w.mode !== 'FLEE') {
      w.mode = 'CARRY';
      const dh = Math.hypot(ctx.home.x - w.x, ctx.home.z - w.z);
      w.dirX = ctx.home.x - w.x; w.dirZ = ctx.home.z - w.z;
      w.target01 = 0.85; w.turn = 3;
      if (dh < 8) { w.hasMeat = false; w.mode = 'ROAM'; }
      w.creep01 += (0 - w.creep01) * Math.min(1, dt * 4);
      continue;
    }
    // Steal-the-kill: converge on the carcass, ring it, then dart in for a chunk.
    // A defended carcass holds them at the bristle radius (hesitate + retreat-circle).
    if (wantSteal && carc && w.mode !== 'FLEE') {
      const dcx = carc.x - w.x, dcz = carc.z - w.z;
      const dc = Math.hypot(dcx, dcz);
      const ring = carc.defended ? 11 : 2.0; // hold off when guarded; bite when not
      if (dc > ring + 1.2) { // CONVERGE — lope straight in, slight flank for a ring
        w.mode = 'STEAL';
        const a = Math.atan2(dcx, dcz) + w.flank * 0.25;
        w.dirX = Math.sin(a); w.dirZ = Math.cos(a);
        w.target01 = carc.defended ? 0.55 : 0.8; w.turn = 3; creep = carc.defended ? 0.5 : 0;
      } else if (carc.defended) { // CIRCLE the guarded kill, hackles up, looking for a gap
        w.mode = 'STEAL';
        const ux = -dcx / Math.max(dc, 1e-3), uz = -dcz / Math.max(dc, 1e-3);
        w.dirX = -uz * Math.sign(w.flank) + ux * (11 - dc) * 0.2;
        w.dirZ = ux * Math.sign(w.flank) + uz * (11 - dc) * 0.2;
        w.target01 = 0.4; w.turn = 3; creep = 0.5;
      } else { // DART IN — reached an undefended carcass: tear a chunk and bolt
        ctx.onStealMeat(i, carc);
        w.hasMeat = true; w.mode = 'CARRY';
      }
      w.creep01 += (creep - w.creep01) * Math.min(1, dt * 4);
      continue;
    }
    if (w.mode === 'STEAL') w.mode = 'ROAM'; // carcass gone / defended off — release
    if (w.mode === 'FLEE') {
      w.dirX = w.fleeX; w.dirZ = w.fleeZ; w.target01 = 1;
      if (w.cd <= 0) w.mode = 'ROAM';
    } else if (w.mode === 'FEED') { // at the carcass (w.tx/tz); player can steal the kill
      const pd = pl ? Math.hypot(pl.x - w.x, pl.z - w.z) : Infinity;
      if (pd < 12 && courage < 0.9) {
        w.mode = 'FLEE'; w.cd = 10;
        w.fleeX = (w.x - pl!.x) / pd; w.fleeZ = (w.z - pl!.z) / pd;
      } else if (w.cd <= 0) w.mode = 'ROAM';
      else {
        const dc = Math.hypot(w.tx - w.x, w.tz - w.z);
        if (dc > 2.5) { w.dirX = w.tx - w.x; w.dirZ = w.tz - w.z; w.target01 = 0.35; }
      }
    } else if (w.mode === 'LUNGE' && pl) {
      const dp = Math.hypot(pl.x - w.x, pl.z - w.z);
      w.dirX = pl.x - w.x; w.dirZ = pl.z - w.z; w.target01 = 1; w.turn = 4;
      if (dp < 1.9) {
        ctx.onBitePlayer(i, pl);
        w.lungeCd = 4.5 + (i % 4) * 1.3;
        w.mode = 'CIRCLE';
      } else if (w.modeT > 4 || dp > 28) w.mode = 'CIRCLE';
    } else if (prey >= 0) { // hunt deer first — same prey as the player
      const d = ctx.deer[prey];
      const dd = Math.hypot(d.x - w.x, d.z - w.z);
      if (w.mode !== 'STALK' && w.mode !== 'CHASE') { w.mode = 'STALK'; w.modeT = 0; }
      if (w.mode === 'STALK') {
        creep = 1; w.target01 = 0.3; w.turn = 2;
        const a = Math.atan2(d.x - w.x, d.z - w.z) + w.flank * 0.6; // flanking approach
        w.dirX = Math.sin(a); w.dirZ = Math.cos(a);
        if (dd < 28 || w.modeT > 6) { w.mode = 'CHASE'; w.modeT = 0; }
      } else { // CHASE
        w.dirX = d.x - w.x; w.dirZ = d.z - w.z; w.target01 = 1; w.turn = 3.2;
        if (dd < 1.7 && w.cd <= 0) { ctx.onBiteDeer(i, prey); w.cd = 1.1; }
        if (dd > 75) w.mode = 'ROAM';
      }
    } else if (pl && courage >= 0.5) { // harass the player
      const dp = Math.hypot(pl.x - w.x, pl.z - w.z);
      const ux = (w.x - pl.x) / Math.max(dp, 1e-3), uz = (w.z - pl.z) / Math.max(dp, 1e-3);
      if (dp > 24) {
        w.mode = 'STALK'; creep = 1; w.target01 = 0.32;
        const a = Math.atan2(pl.x - w.x, pl.z - w.z) + w.flank * 0.5;
        w.dirX = Math.sin(a); w.dirZ = Math.cos(a);
      } else {
        w.mode = 'CIRCLE';
        const R = 18 - 12 * clamp(courage - 0.5, 0, 0.5); // bolder pack circles tighter
        w.dirX = -uz * Math.sign(w.flank) + ux * (R - dp) * 0.15;
        w.dirZ = ux * Math.sign(w.flank) + uz * (R - dp) * 0.15;
        w.target01 = 0.5; w.turn = 3; creep = 0.35;
        const behind = pl.yaw === undefined // no view info: stagger lunges on a timer
          ? Math.sin(time * 0.4 + i * 1.7) > 0.93
          : Math.sin(pl.yaw) * ux + Math.cos(pl.yaw) * uz < -0.5; // >120° off view dir
        if (behind && w.lungeCd <= 0) { w.mode = 'LUNGE'; w.modeT = 0; }
      }
    } else { // ROAM the territory loop
      w.mode = 'ROAM';
      const a = time * 0.045 + w.phase;
      const wx = ctx.home.x + Math.cos(a) * 55, wz = ctx.home.z + Math.sin(a) * 55;
      w.dirX = wx - w.x; w.dirZ = wz - w.z; w.target01 = 0.3; w.turn = 1.8;
    }
    w.creep01 += (creep - w.creep01) * Math.min(1, dt * 4);
  }
}
