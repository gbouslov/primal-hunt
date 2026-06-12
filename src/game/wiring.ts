// Integration glue between session/HUD and the world systems. Owned by the
// integrator (split out of main.ts to respect the 300-line budget). Pure
// orchestration: no scene-graph mutation beyond the player teleport.

import type * as THREE from 'three';
import type { GameAudio } from '../core/audio';
import type { Input } from '../core/input';
import type { Terrain } from '../world/terrain';
import type { PlayerControls } from '../player/controls';
import type { MammothHerd } from '../entities/herd';
import type { Fauna, FaunaEvent } from '../entities/fauna';
import type { HUD } from '../ui/hud';
import type { GameEvent } from '../net/protocol';
import { FAUNA_ID_OFFSET } from '../net/sync';
import { HuntSession, TRAMPLE_DAMAGE, BUTCHER_RANGE } from './session';

const BASE_FOV = 72; // matches Engine's PerspectiveCamera construction
const FOV_LERP = 6; // 1/s
const SNOWLINE_Y = 62; // terrain splat snow ramps 52-78m — cheap surface heuristic
const STEP_RATE = 2.1; // step cadence per metre of ground speed
// Fauna butcher yields (mammoth keeps session defaults: +6 meat, 3 butchers).
const FAUNA_YIELD = {
  deer: { meat: 3, max: 2 },
  wolf: { meat: 1, max: 1 },
} as const;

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
}

export class GameWiring {
  /** Threat-id of the local player ('self' solo; net.selfId in net mode). */
  selfId = 'self';
  private qLatch = false;
  private stepPhase = 0;

  constructor(private readonly d: WiringDeps) {
    const { session, hud, player, terrain, audio } = d;
    // Session never moves the player — the caller teleports on respawn.
    session.on('respawn', (camp) => {
      player.position.x = camp.x;
      player.position.z = camp.z;
      player.position.y = terrain.height(camp.x, camp.z) + 1.7; // eye height
    });
    session.on('death', () => audio.play('death'));
    session.on('roundEnd', (r) => {
      audio.play(r.win ? 'win' : 'lose');
      hud.showRoundEnd(r, () => location.reload());
    });

    // Movement → session/HUD. Damage table per INTEGRATION-movement.
    player.onHardLanding = (speed, severe) => {
      session.playerHit(severe ? 35 + (speed - 19) * 8 : (speed - 12) * 3);
      hud.flashDamage();
      audio.play('hurt');
    };
    // No HUD stamina-mode / audio breath API yet — surface the lockout only.
    player.onStaminaState = (s) => {
      if (s === 'exhausted') hud.toast('EXHAUSTED', 1500);
    };
  }

  /** trample/kill/alert — from the local herd (solo/host) or net GameEvents. */
  animalEvent(type: 'trample' | 'kill' | 'alert', idx: number, x: number, z: number): void {
    const { player, session, hud, audio } = this.d;
    if (type === 'trample') {
      const dx = player.position.x - x, dz = player.position.z - z;
      if (dx * dx + dz * dz < 9) { // within 3 m of that mammoth's trample point
        session.playerHit(TRAMPLE_DAMAGE);
        hud.flashDamage();
        audio.play('hurt');
      } else audio.play('stomp', { x, z }); // someone else got hit nearby
    } else if (type === 'kill') {
      hud.addKill(`MAMMOTH ${idx + 1} FELLED`);
      hud.toast('A MAMMOTH FALLS — BUTCHER IT (E)', 3000);
      audio.play('trumpet', { x, z }); // death bellow
    } else {
      audio.play('trumpet', { x, z }); // alarm
    }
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
    } else if (e.type === 'bite') {
      // No wolf growl/bite sample exists yet — fleshHit/hurt stand in (see gaps).
      if (e.targetId === this.selfId) {
        session.playerHit(e.dmg);
        hud.flashDamage();
        audio.play('hurt');
        audio.play('fleshHit', { x: e.x, z: e.z });
      } else audio.play('fleshHit', { x: e.x, z: e.z }); // someone else got bitten
    } else if (e.type === 'faunakill') {
      hud.addKill(`${e.kind.toUpperCase()} FELLED`);
      hud.toast(`${e.kind === 'deer' ? 'DEER' : 'WOLF'} DOWN — BUTCHER IT (E)`, 3000);
    } else if (e.type === 'deerkill') {
      hud.addKill('WOLVES BROUGHT DOWN A DEER');
    }
  }

  /** Solo-mode fauna events (net mode: HostSync owns fauna.onEvent instead). */
  faunaEvent(e: FaunaEvent): void {
    this.gameEvent(
      e.type === 'bite'
        ? { type: 'bite', targetId: e.targetId, dmg: e.dmg, x: e.x, z: e.z }
        : e.type === 'kill'
          ? { type: 'faunakill', animalId: e.id, kind: e.kind, byPlayer: '', x: e.x, z: e.z }
          : { type: 'deerkill', x: e.x, z: e.z },
    );
  }

  /** Per-frame gameplay glue. Call inside world(), after player.update(dt). */
  frame(dt: number): void {
    const { input, player, session, hud, camera, audio, herd, terrain } = this.d;
    // Sprint FOV stretch: lerp toward base + player's bias (0 or +6).
    const targetFov = BASE_FOV + player.targetFovBias;
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, FOV_LERP * dt);
      camera.updateProjectionMatrix();
    }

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
    session.setSprinting(
      (input.down('ShiftLeft') || input.down('ShiftRight')) && player.groundSpeed > 0.5);
    session.update(dt); // fires HUD vitals/hunger/timer via hud.bind()
    hud.setCompass(player.viewYaw);
    this.butcher(dt);
    // KeyQ = feed (edge-triggered; Input has no pressed-once API).
    if (input.down('KeyQ')) {
      if (!this.qLatch) {
        this.qLatch = true;
        hud.toast(session.feed() ? 'THE TRIBE EATS' : 'NO MEAT', 1100);
      }
    } else this.qLatch = false;
  }

  /** E-hold harvest loop on the nearest harvestable carcass within range. */
  private butcher(dt: number): void {
    const { session, hud, input } = this.d;
    const c = this.harvestableCarcass();
    if (c) {
      hud.prompt('HOLD E — BUTCHER');
      if (input.down('KeyE')) {
        if (session.butcherHold(c.key, dt, c.meat, c.max) >= 1) {
          hud.toast(`+${c.meat} MEAT`, 1400);
          this.d.audio.play('squelch');
          this.d.audio.play('pickup');
        }
      } else session.butcherStop();
    } else {
      session.butcherStop();
      hud.prompt(null);
    }
  }

  /** First in-range harvestable carcass: mammoths first, then deer/wolves.
   *  Session butcher keys: mammoth = member index; fauna = FAUNA_ID_OFFSET + id. */
  private harvestableCarcass(): { key: number; meat: number; max: number } | null {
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
      if (c && inRange(c)) return { key: i, meat: 6, max: 3 }; // session defaults
    }
    for (const w of fauna.state()) { // [id, kind, ...] — kind 1 = deer, 2 = wolf
      const id = w[0], y = w[1] === 1 ? FAUNA_YIELD.deer : FAUNA_YIELD.wolf;
      if (!fauna.isDead(id) || !session.canButcher(FAUNA_ID_OFFSET + id, y.max)) continue;
      const c = fauna.carcassPosition(id);
      if (c && inRange(c)) return { key: FAUNA_ID_OFFSET + id, meat: y.meat, max: y.max };
    }
    return null;
  }
}
