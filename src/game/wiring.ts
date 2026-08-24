// Integration glue between session/HUD and the world systems. Owned by the
// integrator (split out of main.ts to respect the 300-line budget). Pure
// orchestration: no scene-graph mutation beyond the player teleport.

import * as THREE from 'three';
import type { GameAudio } from '../core/audio';
import type { Input } from '../core/input';
import type { Terrain } from '../world/terrain';
import type { PlayerControls } from '../player/controls';
import type { MammothHerd } from '../entities/herd';
import type { Fauna, FaunaEvent } from '../entities/fauna';
import type { HUD } from '../ui/hud';
import type { Guide } from '../ui/guide';
import type { BloodVFX } from '../world/blood';
import type { FeelManager } from '../core/feel';
import type { Settings } from '../ui/settings';
import type { WeaponSystem } from '../player/weapons';
import { ANIMAL_KINDS, type ActMsg, type AnimalKind, type GameEvent } from '../net/protocol';
import { FAUNA_ID_OFFSET } from '../net/sync';
import { CARCASS_YIELD, HuntSession, TRAMPLE_DAMAGE, BUTCHER_RANGE } from './session';

/** WELL-FED buff sink — controls/weapons add these setters (INTEGRATION-feast §2b).
 *  Structurally optional so the per-frame buff read compiles + no-ops until they land. */
type MulSink = {
  setSpeedMul?: (m: number) => void;
  setStaminaRegenMul?: (m: number) => void;
  setThrowPowerMul?: (m: number) => void;
};

const FOV_LERP = 6; // 1/s (base FOV now comes from Settings)
const SNOWLINE_Y = 62; // terrain splat snow ramps 52-78m — cheap surface heuristic
const STEP_RATE = 2.1; // step cadence per metre of ground speed
const SNOW_VISUAL_Y = 52; // blood tints vivid where the splat snow ramp starts
const WOUND_HP: Record<AnimalKind, number> = {
  mammoth: 30, deer: 30, wolf: 25, hare: 1, bison: 55, reindeer: 30,
};
const UP = new THREE.Vector3(0, 1, 0); // butcher gore-puff direction
/** World bearing in degrees (0 = north = -Z, 90 = east) — matches hud compass math. */
const bearingDeg = (dx: number, dz: number): number =>
  (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
const RANGE_LABEL: Record<AnimalKind, string> = {
  mammoth: 'MAMMOTHS',
  deer: 'DEER',
  wolf: 'WOLVES',
  hare: 'HARES',
  bison: 'BISON',
  reindeer: 'REINDEER',
};
type WildlifeCluster = { kind: AnimalKind; x: number; z: number; n: number };

export interface WiringDeps {
  camera: THREE.PerspectiveCamera;
  audio: GameAudio;
  input: Input;
  terrain: Terrain;
  player: PlayerControls;
  herd: MammothHerd;
  fauna: Fauna;
  session: HuntSession;
  hud: HUD;
  guide: Guide;
  blood: BloodVFX;
  feel: FeelManager;
  settings: Settings;
  weapons: WeaponSystem;
  onReindeerCrossingCue?: () => void;
}

export class GameWiring {
  /** Threat-id of the local player ('self' solo; net.selfId in net mode). */
  selfId = 'self';
  /** Net hookup (main.ts): guest → host act requests; null solo. */
  sendAct: ((act: ActMsg) => void) | null = null;
  /** True while this peer is a guest (main.ts flips false on host promotion). */
  isGuest = false;
  /** FIRST-KILL beat (GAME-DESIGN §4): main.ts (≤2 lines) connects tribe.cheer() +
   *  evolveSting audio here, since wiring can't see the tribe. Fired once per run. */
  onFirstKill: (() => void) | null = null;
  private firstKillDone = false;
  private qLatch = false;
  private stepPhase = 0;
  private growlT = 1.5; // wolf-proximity growl pacing
  private rangeT = 0; // ~0.5s throttle for the range readout recompute
  private missTips = 0; // first-minute miss-coaching tips fired (cap 2)
  private reindeerCrossingTip = false; // opening migration → actionable throw moment

  constructor(private readonly d: WiringDeps) {
    const { session, hud, player, terrain, audio, guide } = d;
    // FEAST FLIP: the feast STARTS empty, so don't fire a "low" alarm on an empty
    // meter — prompt the feed-the-fire tip once the first meat is in hand and we're
    // not already WELL-FED. (guide.lowHunger copy is reframed to the feast ask.)
    session.on('update', (s) => { if (!s.wellFed && s.meat > 0) guide.notify('lowHunger'); });
    // FEAST CELEBRATION (GAME-DESIGN §1.3/§4): tier-up cheer + tier-name toast.
    // The fire-flare itself lives in the world/FX owner's camp system; this fires
    // the audio sting + the LEGENDARY-FEAST banner as each 25/50/75/100 is crossed.
    session.on('feastTier', (t) => {
      audio.play('trumpet'); // tribe-shout sting (audio owner's `feastCheer` cue is the ideal)
      hud.toast(t.label, 2200);
    });
    // Session never moves the player — the caller teleports on respawn.
    session.on('respawn', (camp) => {
      player.position.x = camp.x;
      player.position.z = camp.z;
      player.position.y = terrain.height(camp.x, camp.z) + 1.7; // eye height
    });
    session.on('death', () => audio.play('death'));
    // roundEnd UI (the cave-painting SagaCard) is mounted by the orchestrator in
    // main.ts (INTEGRATION-feast ASK 3) so it can own the PLAY AGAIN / lobby-return.

    // Movement → session/HUD. Damage table per INTEGRATION-movement.
    player.onHardLanding = (speed, severe) => {
      session.playerHit(severe ? 35 + (speed - 19) * 8 : (speed - 12) * 3);
      hud.flashDamage();
      this.d.feel.damageTilt(null, player.viewYaw); // straight nod from the impact
      audio.play('hurt');
    };
    // No HUD stamina-mode / audio breath API yet — surface the lockout only.
    player.onStaminaState = (s) => {
      if (s === 'exhausted') {
        hud.toast('EXHAUSTED', 1500);
        // WINDED COACHING (first-minute beat 5): teach that the feast buff fixes this.
        guide.notifyOnce('winded', 'WINDED — WALK IT OFF. A FED HUNTER RUNS LONGER.');
      }
    };
  }

  /** MISS COACHING (first-minute beat 1): a thrown projectile stuck/landed in the
   *  terrain without hitting an animal. If a living herd member sits within ~45m of
   *  the player→impact aim ray, fire a one-shot directional tip — SHORT if the throw
   *  fell short of that target, WIDE if it sailed past/around it. Two tips max. */
  noteMiss(point: { x: number; z: number }): void {
    if (this.missTips >= 2) return;
    const { player, herd, guide } = this.d;
    const px = player.position.x, pz = player.position.z;
    const ax = point.x - px, az = point.z - pz; // aim ray, player → impact
    const aimLen = Math.hypot(ax, az);
    if (aimLen < 1) return;
    const ux = ax / aimLen, uz = az / aimLen; // unit aim direction
    let bestPerp = Infinity, bestAlong = 0;
    for (const w of herd.state()) { // [id, kind, x, z, yaw, speed01, hp]
      if (w[6] <= 0) continue; // dead member
      const tx = w[2] - px, tz = w[3] - pz;
      const along = tx * ux + tz * uz; // projection of target onto the aim ray
      if (along <= 0) continue; // behind the throw
      const perp = Math.abs(tx * uz - tz * ux); // lateral offset from the ray
      if (perp < bestPerp) { bestPerp = perp; bestAlong = along; }
    }
    if (bestPerp > 45) return; // not aiming near any herd member — stay silent
    this.missTips++;
    // Short = the spear's flight stopped well before the target's range along the ray.
    if (aimLen < bestAlong - 6) guide.notifyOnce('missShort', 'SHORT — ARC HIGHER OR CREEP CLOSER', true);
    else guide.notifyOnce('missWide', 'WIDE — STEADY THE AIM (HOLD [F])', true);
  }

  /** trample/kill/alert — from the local herd (solo/host) or net GameEvents. */
  animalEvent(type: 'trample' | 'kill' | 'alert', idx: number, x: number, z: number): void {
    const { player, session, hud, audio } = this.d;
    if (type === 'trample') {
      const dx = player.position.x - x, dz = player.position.z - z;
      if (dx * dx + dz * dz < 9) { // within 3 m of that mammoth's trample point
        session.playerHit(TRAMPLE_DAMAGE);
        hud.flashDamage();
        this.d.feel.damageTilt({ x: player.position.x - x, z: player.position.z - z }, player.viewYaw);
        audio.play('hurt');
        this.d.guide.notify('damaged');
      } else audio.play('stomp', { x, z }); // someone else got hit nearby
    } else if (type === 'kill') {
      hud.addKill(`MAMMOTH ${idx + 1} FELLED`);
      hud.killBurst('MAMMOTH DOWN', 'THE TRIBE ROARS');
      hud.toast('A MAMMOTH FALLS — BUTCHER IT (E)', 3000);
      audio.play('trumpet', { x, z }); // death bellow
      audio.play('tribeRoar');
      this.d.guide.notify('killAnimal');
      this.firstKill();
      if (this.d.herd.wasMiredKill(idx)) {
        session.noteIceTrap();
        hud.sagaMoment('ICE DRIVE', 'Mammoth broke through the lake. Butcher fast: this one feeds legends.');
        hud.clipMoment('ICE-DRIVE MAMMOTH', 'Frozen lake, falling giant, tribe roaring. This is the brag card.');
      } else {
        hud.sagaMoment('MAMMOTH DOWN', 'The ground shook. The tribe will tell this one around the fire.');
        hud.clipMoment('MAMMOTH DOWN', 'The biggest body on the steppe hit the snow. Butcher it into a legend.');
      }
      session.noteKill('mammoth'); // saga tally (solo = always local; coop may over-count a teammate's)
    } else {
      audio.play('trumpet', { x, z }); // alarm
    }
  }

  /** FIRST-KILL beat (GAME-DESIGN §4): on the run's first animal kill (any species)
   *  layer a killfeed banner + the choir-riser sting, and let main.ts cheer the tribe
   *  via onFirstKill (wiring can't see the tribe). Fires at most once per run. */
  private firstKill(): void {
    if (this.firstKillDone) return;
    this.firstKillDone = true;
    this.d.guide.clearForClip();
    this.d.hud.addKill('FIRST BLOOD — THE TRIBE WILL FEAST');
    this.d.audio.evolveSting(); // reuse the existing choir-riser (no new synth)
    this.onFirstKill?.();
  }

  /** Net GameEvent → animalEvent. Kill events carry no position; use the carcass. */
  gameEvent(e: GameEvent): void {
    const { session, hud, audio } = this.d;
    if (e.type === 'kill') {
      const c = this.d.herd.carcassPosition(e.animalId);
      const p = this.d.player.position;
      this.animalEvent('kill', e.animalId, c?.x ?? p.x, c?.z ?? p.z);
    } else if (e.type === 'trample' || e.type === 'alert') {
      this.animalEvent(e.type, e.memberIndex, e.x, e.z);
    } else if (e.type === 'meat') {
      session.applyRemote(e, this.selfId);
      if (e.byPlayer === this.selfId) {
        if (this.isGuest) hud.toast(`+${e.amount} MEAT`, 1400); // host-granted harvest
      } else hud.addKill(`TRIBE +${e.amount} MEAT`);
    } else if (e.type === 'feed') {
      if (e.byPlayer !== this.selfId) hud.toast('THE TRIBE EATS', 1100);
    } else if (e.type === 'hunger') {
      session.applyRemote(e, this.selfId);
    } else if (e.type === 'bite') {
      audio.play('biteSnap', { x: e.x, z: e.z });
      if (e.targetId === this.selfId) {
        session.playerHit(e.dmg);
        hud.flashDamage();
        const p = this.d.player;
        this.d.feel.damageTilt({ x: p.position.x - e.x, z: p.position.z - e.z }, p.viewYaw);
        audio.play('hurt');
        this.d.guide.notify('damaged');
      }
    } else if (e.type === 'faunakill') {
      const hare = e.kind === 'hare' || (e.kind === 'deer' && this.d.fauna.isHare(e.animalId));
      const label = hare ? 'SNOW HARE' : e.kind.toUpperCase();
      hud.addKill(hare ? 'SNOW HARE POOF' : `${label} FELLED`);
      hud.killBurst(hare ? 'HARE POOF' : `${label} DOWN`, hare ? '+1 MEAT' : 'BUTCHER IT');
      hud.toast(hare ? '+1 MEAT ON THAT HARE — BUTCHER IT (E)' : `${label} DOWN — BUTCHER IT (E)`, 3000);
      if (hare) audio.play('pickup');
      else audio.play('tribeRoar');
      this.firstKill();
      hud.sagaMoment(
        hare ? 'HARE POOF' : `${label} DOWN`,
        hare ? 'Tiny win, loud laugh. Butcher it and feed the fire.'
          : `${label} on the snow. Turn the hit into meat before the pack notices.`,
      );
      hud.clipMoment(
        hare ? 'HARE POOF' : `${label} DOWN`,
        hare ? 'First tiny win: fast, funny, already food for the fire.'
          : e.kind === 'reindeer'
            ? 'Clean throw through the migration. Butcher it, then dare a friend to beat the saga.'
            : `${label} dropped. Butcher it and make the run worth sharing.`,
      );
      session.noteKill(hare ? 'hare' : e.kind); // saga tally
    } else if (e.type === 'deerkill') {
      hud.addKill('WOLVES BROUGHT DOWN A DEER');
    } else if (e.type === 'meatSteal') {
      // Wolves tore a chunk off an undefended carcass: burn one butcher slot off
      // that carcass (amount 0 = no tribe score) so its remaining yield drops.
      // Same key scheme canButcher uses; grantRemoteButcher no-ops once capped.
      session.grantRemoteButcher(e.carcass, 0, this.carcassMax(e.carcass), session.tribe);
      session.noteWolfSteal();
      hud.toast('WOLVES TOOK MEAT', 2200);
      audio.play('wolfBark', { x: e.x, z: e.z });
    } else if (e.type === 'stampede') {
      session.noteStampede();
      hud.addKill('RED DEER STAMPEDE');
      hud.killBurst('STAMPEDE', `${e.n} DEER CROSS THE STEPPE`);
      hud.sagaMoment('STAMPEDE', `${e.n} red deer split the hunt. Chase the chaos or get trampled by it.`);
      hud.toast('RED DEER STAMPEDE — MOVE OR RIDE THE CHAOS', 3200);
      audio.play('deerSnort', { x: e.x, z: e.z });
    } else if (e.type === 'migration') {
      session.noteMigration();
      hud.addKill('REINDEER MIGRATION');
      hud.killBurst('MIGRATION', `${e.n} REINDEER CROSS THE STEPPE`);
      hud.sagaMoment('REINDEER RIVER', `${e.n} runners cut across the ice. Lead one throw and make the clip.`);
      hud.toast('REINDEER RIVER — CUT ACROSS OR RIDE THE FLOW', 3200);
      audio.play('deerSnort', { x: e.x, z: e.z });
    } else if (e.type === 'wolfRouted') {
      session.noteWolfRout();
      hud.addKill(e.n > 1 ? 'WOLF PACK BROKE' : 'WOLF BROKE OFF');
      hud.killBurst('PACK BREAKS', e.n > 1 ? `${e.n} WOLVES BACK OFF` : 'THE WOLF BACKS OFF');
      hud.sagaMoment('PACK BREAKS', e.n > 1 ? `${e.n} wolves backed off the wound.` : 'The wolf felt the wound and chose distance.');
      hud.toast(e.n > 1 ? 'WOLVES RESPECT THE WOUND' : 'WOLF RESPECTS THE WOUND', 2200);
      audio.play('wolfBark', { x: e.x, z: e.z });
    }
  }

  /** Max butcher slots for a carcass key (mammoth 3; deer 2; wolf 1). */
  private carcassMax(key: number): number {
    if (key < FAUNA_ID_OFFSET) return CARCASS_YIELD.mammoth.max;
    const id = key - FAUNA_ID_OFFSET;
    for (const w of this.d.fauna.state()) {
      if (w[0] === id) return CARCASS_YIELD[ANIMAL_KINDS[w[1]] ?? 'deer'].max;
    }
    return this.d.fauna.isHare(id) ? CARCASS_YIELD.hare.max : CARCASS_YIELD.deer.max;
  }

  /** Solo-mode fauna events (net mode: HostSync owns fauna.onEvent instead). */
  faunaEvent(e: FaunaEvent): void {
    this.gameEvent(
      e.type === 'bite'
        ? { type: 'bite', targetId: e.targetId, dmg: e.dmg, x: e.x, z: e.z }
        : e.type === 'meatSteal'
          ? { type: 'meatSteal', carcass: e.carcass, x: e.x, z: e.z }
          : e.type === 'wolfRouted'
            ? { type: 'wolfRouted', x: e.x, z: e.z, n: e.n }
            : e.type === 'kill'
            ? { type: 'faunakill', animalId: e.id, kind: e.kind, byPlayer: '', x: e.x, z: e.z }
            : e.type === 'stampede'
              ? { type: 'stampede', x: e.x, z: e.z, n: e.n }
              : e.type === 'migration'
                ? { type: 'migration', x: e.x, z: e.z, n: e.n }
            : { type: 'deerkill', x: e.x, z: e.z },
    );
  }

  /** Per-frame gameplay glue. Call inside world(), after player.update(dt). */
  frame(dt: number): void {
    const { input, player, session, hud, camera, audio, herd, terrain } = this.d;
    // Sprint FOV stretch: lerp toward settings base + player's bias + aim pinch.
    const targetFov = this.d.settings.fov + player.targetFovBias + this.d.weapons.aimFovPinch;
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, FOV_LERP * dt);
      camera.updateProjectionMatrix();
    }

    // WELL-FED buff (GAME-DESIGN §1.1): +15% move speed & stamina regen, +10% throw
    // power while the meter's warm glow lasts. Per-frame read, mirrors the sensMul
    // pattern. The mul setters are owned by controls/weapons; structurally optional
    // here so this compiles + safely no-ops until those owners add them — then the
    // buff lands automatically with no further wiring.
    const wf = session.wellFed;
    (player as MulSink).setSpeedMul?.(wf ? 1.15 : 1);
    (player as MulSink).setStaminaRegenMul?.(wf ? 1.15 : 1);
    (this.d.weapons as MulSink).setThrowPowerMul?.(wf ? 1.1 : 1);
    hud.setWellFed(wf, session.getWellFed());
    // Audio: listener follows the player; ambient self-guards until init.
    audio.setListener(player.position.x, player.position.z, player.viewYaw);
    audio.startAmbient();
    this.stepPhase += player.groundSpeed * dt * STEP_RATE;
    if (this.stepPhase > 1) {
      this.stepPhase = 0;
      if (player.groundSpeed > 0.5) {
        const snow = terrain.height(player.position.x, player.position.z) > SNOWLINE_Y;
        audio.footstep(snow ? 'snow' : 'grass');
      }
    }
    // Charge rumble (host/solo only — guest members never enter CHARGE mode).
    const c = herd.charger(player.position.x, player.position.z);
    audio.chargeLoop(!!c, c ?? undefined);
    this.animalBeds(dt); // gallop / mammoth-breath / wolf-growl from animal wires
    session.setSprinting(
      (input.down('ShiftLeft') || input.down('ShiftRight')) && player.groundSpeed > 0.5);
    session.update(dt); // fires HUD vitals/hunger/timer via hud.bind()
    hud.setCompass(player.viewYaw);
    this.markers(); // per-species wildlife centroid pips on the compass tape
    this.rangeT -= dt;
    if (this.rangeT <= 0) { this.rangeT = 0.5; this.rangeReadout(); }
    this.bloodTrail(); // wounded animals drip every ~2m (host, solo AND guests)
    this.butcher(dt);
    // KeyQ = feed (edge-triggered; Input has no pressed-once API).
    if (input.down('KeyQ')) {
      if (!this.qLatch) {
        this.qLatch = true;
        const ate = session.feed(); // guest feed() = optimistic bump; host confirms
        if (ate && this.isGuest) this.sendAct?.({ act: 'feed' });
        hud.toast(ate ? 'THE TRIBE EATS' : 'NO MEAT', 1100);
      }
    } else this.qLatch = false;
  }

  /** Positional audio beds derived from animal wires (no new entity APIs):
   *  fleeing-deer gallop, grazing-mammoth breath, near-wolf growls. */
  private animalBeds(dt: number): void {
    const { herd, fauna, player, audio } = this.d;
    const px = player.position.x, pz = player.position.z;
    let gal: [number, number] | null = null, galD = Infinity;
    let graze: [number, number] | null = null, grazeD = Infinity;
    let wolf: [number, number] | null = null, wolfD = Infinity;
    for (const w of herd.state()) { // speed01 < 0.15 ≈ GRAZE
      if (w[6] <= 0 || w[5] >= 0.15) continue;
      const d = Math.hypot(w[2] - px, w[3] - pz);
      if (d < grazeD) { grazeD = d; graze = [w[2], w[3]]; }
    }
    for (const w of fauna.state()) {
      if (w[6] <= 0) continue;
      const d = Math.hypot(w[2] - px, w[3] - pz);
      const kind = ANIMAL_KINDS[w[1]] ?? 'deer';
      if ((kind === 'deer' || kind === 'hare' || kind === 'bison' || kind === 'reindeer') && w[5] > 0.6 && d < galD) {
        galD = d; gal = [w[2], w[3]];
      }
      if (kind === 'wolf' && d < wolfD) { wolfD = d; wolf = [w[2], w[3]]; }
    }
    audio.gallopLoop(!!gal && galD < 120, gal ? { x: gal[0], z: gal[1] } : undefined);
    audio.mammothIdleLoop(!!graze && grazeD < 35, graze ? { x: graze[0], z: graze[1] } : undefined);
    if (wolf && wolfD < 18) { // pack is on you — growls every few seconds
      this.growlT -= dt;
      if (this.growlT <= 0) {
        this.growlT = 3 + Math.random() * 3;
        audio.play('wolfGrowl', { x: wolf[0], z: wolf[1] });
      }
    } else this.growlT = Math.max(this.growlT, 1.5);
  }

  private wildlifeClusters(): WildlifeCluster[] {
    const { herd, fauna } = this.d;
    const out: WildlifeCluster[] = [];
    let hx = 0, hz = 0, hn = 0;
    for (const w of herd.state()) if (w[6] > 0) { hx += w[2]; hz += w[3]; hn++; }
    if (hn) out.push({ kind: 'mammoth', x: hx / hn, z: hz / hn, n: hn });
    out.push(...fauna.clusters());
    return out;
  }

  /** RANGE READOUT (first-minute beat 2): live distance to the nearest living
   *  wildlife cluster, shown under the compass while the player faces within
   *  ~30° of it (e.g. "BISON · 235M"). Fades out when looking away. */
  private rangeReadout(): void {
    const { player, hud, guide } = this.d;
    const p = player.position;
    const heading = (((-player.viewYaw * 180) / Math.PI) % 360 + 360) % 360;
    let best: { c: WildlifeCluster; dist: number; score: number } | null = null;
    for (const c of this.wildlifeClusters()) {
      const bearing = bearingDeg(c.x - p.x, c.z - p.z);
      const off = Math.abs(((bearing - heading + 540) % 360) - 180); // 0..180°
      if (off > 30) continue;
      const dist = Math.hypot(c.x - p.x, c.z - p.z);
      const score = off * 12 + dist / 30;
      if (!best || score < best.score) best = { c, dist, score };
    }
    if (best && best.c.kind === 'reindeer' && best.dist <= 65 && !this.reindeerCrossingTip) {
      this.reindeerCrossingTip = true;
      this.d.onReindeerCrossingCue?.();
      hud.sagaMoment('REINDEER RIVER', 'Lead one runner now. A clean throw here becomes the clip.');
      guide.notifyOnce('reindeerCrossing',
        'REINDEER CROSSING — HOLD [F], LEAD A RUNNER, RELEASE [LMB]', true);
      hud.toast('REINDEER CROSSING — THROW NOW', 1800);
    }
    hud.setRange(best ? `${RANGE_LABEL[best.c.kind]} · ${Math.round(best.dist)}M` : null);
  }

  /** Compass animal markers: centroid bearings of each live visible wildlife cluster. */
  private readonly bearings: number[] = [];
  private markers(): void {
    const { player, hud } = this.d;
    this.bearings.length = 0;
    const p = player.position;
    for (const c of this.wildlifeClusters()) this.bearings.push(bearingDeg(c.x - p.x, c.z - p.z));
    hud.setMarkers(this.bearings);
  }

  /** Wounded-prey drip every ~2m of travel (INTEGRATION-blood §3). */
  private readonly lastDrip = new Map<string, { x: number; z: number }>();
  private bloodTrail(): void {
    const { herd, fauna, blood } = this.d;
    // AnimalWire = [id, kind, x, z, yaw, speed01, hp]
    for (const w of [...herd.state(), ...fauna.state()]) {
      const kind = ANIMAL_KINDS[w[1]] ?? 'mammoth';
      const key = `${w[1]}-${w[0]}`;
      if (w[6] <= 0 || w[6] >= WOUND_HP[kind]) { this.lastDrip.delete(key); continue; }
      const p = this.lastDrip.get(key);
      const moved = p ? Math.hypot(w[2] - p.x, w[3] - p.z) : Infinity;
      if (moved >= 2) {
        blood.trailDrip(w[2], w[3]);
        this.lastDrip.set(key, { x: w[2], z: w[3] });
      }
    }
  }

  /** E-hold harvest loop on the nearest harvestable carcass within range. */
  private butcher(dt: number): void {
    const { session, hud, input, blood, terrain, player, guide } = this.d;
    const c = this.harvestableCarcass();
    if (c) {
      hud.prompt('HOLD E — BUTCHER'); // pre-prompt: shows before any input
      // BUTCHER CLARITY (first-minute beat 4): first carcass within 12m teaches the
      // full loop — butcher to meat, then feed the fire.
      const dx = player.position.x - c.pos.x, dz = player.position.z - c.pos.z;
      if (dx * dx + dz * dz < 144) {
        guide.notifyOnce('firstCarcass',
          "IT'S DOWN — BUTCHER IT (HOLD [E]) THEN FEED THE FIRE ([Q])");
      }
      if (input.down('KeyE')) {
        if (session.butcherHold(c.key, dt, c.meat, c.max) >= 1) {
          if (this.isGuest) {
            this.sendAct?.({ act: 'butcher', carcass: c.key, tribe: session.tribe });
            hud.toast('CLAIMING…', 800); // host's 'meat' event confirms (+N MEAT)
          } else hud.toast(`+${c.meat} MEAT`, 1400);
          this.d.audio.play('squelch');
          this.d.audio.play('pickup');
          this.d.guide.notify('meatGained');
          const snowy = terrain.height(c.pos.x, c.pos.z) > SNOW_VISUAL_Y;
          blood.decal(c.pos.x, c.pos.z, 1.1 + Math.random() * 0.5, snowy);
          blood.spray(c.pos, UP, 0.45, snowy); // gore puff per completed stage
        }
      } else session.butcherStop();
    } else {
      session.butcherStop();
      hud.prompt(null);
    }
  }

  /** First in-range harvestable carcass: mammoths first, then fauna.
   *  Session butcher keys: mammoth = member index; fauna = FAUNA_ID_OFFSET + id. */
  private harvestableCarcass(): { key: number; meat: number; max: number; pos: THREE.Vector3 } | null {
    const { player, session, herd, fauna } = this.d;
    const r2 = BUTCHER_RANGE * BUTCHER_RANGE;
    const inRange = (c: THREE.Vector3): boolean => {
      const dx = player.position.x - c.x, dz = player.position.z - c.z;
      return dx * dx + dz * dz < r2;
    };
    const count = herd.state().length;
    for (let i = 0; i < count; i++) {
      if (!herd.isDead(i) || !session.canButcher(i)) continue;
      const c = herd.carcassPosition(i);
      // MIRED KILL (GAME-DESIGN §2): a mammoth driven onto the ice + killed while
      // stuck yields +50% meat (6 → 9). wasMiredKill latches through death.
      if (c && inRange(c)) {
        const meat = herd.wasMiredKill(i) ? 9 : 6;
        return { key: i, meat, max: 3, pos: c };
      }
    }
    for (const w of fauna.state()) {
      const id = w[0], y = CARCASS_YIELD[ANIMAL_KINDS[w[1]] ?? 'deer'];
      if (!fauna.isDead(id) || !session.canButcher(FAUNA_ID_OFFSET + id, y.max)) continue;
      const c = fauna.carcassPosition(id);
      if (c && inRange(c)) return { key: FAUNA_ID_OFFSET + id, meat: y.meat, max: y.max, pos: c };
    }
    return null;
  }
}
