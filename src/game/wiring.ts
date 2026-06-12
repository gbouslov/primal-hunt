// Integration glue between session/HUD and the world systems. Owned by the
// integrator (split out of main.ts to respect the 300-line budget). Pure
// orchestration: no scene-graph mutation beyond the player teleport.

import type * as THREE from 'three';
import type { GameAudio } from '../core/audio';
import type { Input } from '../core/input';
import type { Terrain } from '../world/terrain';
import type { PlayerControls } from '../player/controls';
import type { MammothHerd } from '../entities/herd';
import type { HUD } from '../ui/hud';
import type { GameEvent } from '../net/protocol';
import { HuntSession, TRAMPLE_DAMAGE, BUTCHER_RANGE } from './session';

const BASE_FOV = 72; // matches Engine's PerspectiveCamera construction
const FOV_LERP = 6; // 1/s
const SNOWLINE_Y = 62; // terrain splat snow ramps 52-78m — cheap surface heuristic
const STEP_RATE = 2.1; // step cadence per metre of ground speed

export interface WiringDeps {
  camera: THREE.PerspectiveCamera;
  audio: GameAudio;
  input: Input;
  terrain: Terrain;
  player: PlayerControls;
  herd: MammothHerd;
  session: HuntSession;
  hud: HUD;
}

export class GameWiring {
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
    if (e.type === 'kill') {
      const c = this.d.herd.carcassPosition(e.animalId);
      const p = this.d.player.position;
      this.animalEvent('kill', e.animalId, c?.x ?? p.x, c?.z ?? p.z);
    } else if (e.type === 'trample' || e.type === 'alert') {
      this.animalEvent(e.type, e.memberIndex, e.x, e.z);
    }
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
    const { player, session, hud, herd, input } = this.d;
    let near = -1;
    const count = herd.state().length;
    for (let i = 0; i < count; i++) {
      if (!herd.isDead(i) || !session.canButcher(i)) continue;
      const c = herd.carcassPosition(i);
      if (!c) continue;
      const dx = player.position.x - c.x, dz = player.position.z - c.z;
      if (dx * dx + dz * dz < BUTCHER_RANGE * BUTCHER_RANGE) { near = i; break; }
    }
    if (near >= 0) {
      hud.prompt('HOLD E — BUTCHER');
      if (input.down('KeyE')) {
        if (session.butcherHold(near, dt) >= 1) {
          hud.toast('+6 MEAT', 1400);
          this.d.audio.play('squelch');
          this.d.audio.play('pickup');
        }
      } else session.butcherStop();
    } else {
      session.butcherStop();
      hud.prompt(null);
    }
  }
}
