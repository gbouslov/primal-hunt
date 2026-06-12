import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from '../world/terrain';
import type { AnimalWire } from '../net/protocol';
import { buildRavenGeo, buildRavenMaterial } from './scavenger-geo';

// Ravens — the steppe's signposting. A loose unkindness wheels over the biggest
// concentration of meat: a fresh carcass, failing that the densest live herd.
// They ARE the minimap — "birds mean something's there."
//
// Visual targets: wedge tail + fingered wingtips + heavy bill silhouette, glide-
// flap-flap-glide rhythm, banking into the circle, near-black with cool blue-grey
// sheen (never pure black per ART-DIRECTION). ~1 draw call via InstancedMesh.

const RAVEN_COUNT = 5;
const SPAWN_RANGE = 400;  // only wheel over a focus within this of the player
const RING_R      = 11;   // horizontal circling radius
const RING_R_VAR  = 5;
const ALT         = 26;   // mean height above the focus point
const ALT_VAR     = 7;
const SPEED       = 0.55; // rad/s base orbit rate
const CAW_RANGE   = 60;   // audible caw radius
const CAW_MIN_GAP = 1.4;  // seconds between caws (whole flock)

// Glide-flap rhythm: GLIDE for ~GLIDE_DUR seconds, then FLAP_BEATS fast flaps.
const GLIDE_DUR   = 1.9;  // seconds per glide phase
const FLAP_BEATS  = 2;    // number of fast flaps per burst
const FLAP_PERIOD = 0.22; // seconds per single flap (full cycle down+up)
const BURST_DUR   = FLAP_BEATS * FLAP_PERIOD;

// Dive-and-rise: when over a carcass, occasional shallow stoop.
const DIVE_CHANCE_PER_S = 0.018; // per-bird, per-second probability of starting a dive
const DIVE_DOWN   = 4.2;  // metres to descend
const DIVE_SPEED  = 0.4;  // fraction of total alt per-second (fast)
const RISE_SPEED  = 0.12; // slower recovery

// Ground-hop: 1–2 ravens land near an old carcass and hop/fly off on approach.
const HOP_COUNT   = 2;
const HOP_PLAYER_FLUSH = 8.0; // metres, player this close → land ravens flush off

interface Focus { x: number; z: number; isCarcass: boolean }

// Per-raven flight state — deterministic seed, mutable during update.
interface Bird {
  ring:     number;  // orbit radius
  alt:      number;  // base altitude offset from focus
  phase:    number;  // orbit angle (radians)
  rate:     number;  // orbit rate (rad/s, signed for direction)
  // Glide-flap cycle
  cycleT:   number;  // time within current phase [0..glide_dur or 0..burst_dur]
  inGlide:  boolean; // true = gliding, false = flapping
  flapAng:  number;  // current wing-dihedral angle (radians, 0 = level)
  // Altitude wander
  altPhase: number;  // low-freq sine phase
  altAmp:   number;  // wander amplitude
  // Dive state
  diveT:    number;  // seconds since dive started, -1 = not diving
  diveAlt:  number;  // altitude at dive start
  // Ground-hop (only for indices 0..HOP_COUNT-1 when focus is a carcass)
  hopping:  boolean;
  hopT:     number;  // hop animation timer
  hopPhase: number;  // which hop in the sequence
}

export class Scavengers {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private birds: Bird[] = [];
  private dummy = new THREE.Object3D();
  private focus    = new THREE.Vector3();
  private haveFocus = false;
  private cawT  = 0;
  private terrain: Terrain;

  /** Set by the orchestrator to play a positional caw. No-op until wired. */
  onCaw: ((x: number, z: number) => void) | null = null;

  constructor(scene: THREE.Object3D, terrain: Terrain, seed = WORLD_SEED + 9100) {
    this.terrain = terrain;
    const geo = buildRavenGeo();
    const mat = buildRavenMaterial();
    this.mesh = new THREE.InstancedMesh(geo, mat, RAVEN_COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0; // hidden until a focus appears
    this.group.add(this.mesh);
    scene.add(this.group);

    const rng = mulberry32(seed);
    for (let i = 0; i < RAVEN_COUNT; i++) {
      this.birds.push({
        ring:     RING_R + (rng() - 0.5) * 2 * RING_R_VAR,
        alt:      ALT + (rng() - 0.5) * 2 * ALT_VAR,
        phase:    rng() * Math.PI * 2,
        rate:     SPEED * (0.8 + rng() * 0.4) * (rng() < 0.5 ? 1 : -1),
        cycleT:   rng() * GLIDE_DUR,   // stagger cycle starts
        inGlide:  true,
        flapAng:  0,
        altPhase: rng() * Math.PI * 2,
        altAmp:   1.2 + rng() * 1.8,
        diveT:    -1,
        diveAlt:  0,
        hopping:  false,
        hopT:     rng() * 0.5,
        hopPhase: 0,
      });
    }
  }

  /**
   * @param dt  frame delta seconds
   * @param time wall-clock seconds
   * @param player listener position (range-gates the caw + chooses near foci)
   * @param herd mammoth AnimalWires (densest live cluster = a focus if no carcass)
   * @param carcasses world positions of fresh carcasses (highest-priority focus)
   */
  update(
    dt: number, time: number, player: THREE.Vector3,
    herd: AnimalWire[], carcasses: THREE.Vector3[],
  ): void {
    const target = this.pickFocus(player, herd, carcasses);
    if (!target) { this.mesh.count = 0; this.haveFocus = false; return; }

    // Ease wheel center toward focus so the flock drifts, never teleports.
    if (!this.haveFocus) {
      this.focus.set(target.x, 0, target.z);
      this.haveFocus = true;
    }
    this.focus.x += (target.x - this.focus.x) * Math.min(1, dt * 0.4);
    this.focus.z += (target.z - this.focus.z) * Math.min(1, dt * 0.4);

    const isCarcass = target.isCarcass;
    const baseY = player.y;
    const playerDist = Math.hypot(this.focus.x - player.x, this.focus.z - player.z);

    this.mesh.count = RAVEN_COUNT;

    for (let i = 0; i < RAVEN_COUNT; i++) {
      const b = this.birds[i];

      // --- Ground-hop for first HOP_COUNT birds near a carcass ---
      const canHop = i < HOP_COUNT && isCarcass;
      if (canHop && playerDist > HOP_PLAYER_FLUSH * 2.5 && !b.hopping) {
        // Land this bird: freeze its orbit phase, drop to ground level.
        b.hopping = true;
        b.hopPhase = 0;
        b.hopT = 0;
      } else if (b.hopping && playerDist < HOP_PLAYER_FLUSH) {
        // Flush off: return to orbit.
        b.hopping = false;
      }

      if (b.hopping) {
        this.poseGroundBird(i, b, dt, time, baseY);
        continue;
      }

      // --- Advance orbit ---
      b.phase += dt * b.rate;

      // --- Glide-flap cycle ---
      b.cycleT += dt;
      if (b.inGlide) {
        // Damp wing angle back to glide dihedral (slight up) during glide.
        b.flapAng += (0.08 - b.flapAng) * Math.min(1, dt * 6);
        if (b.cycleT >= GLIDE_DUR) {
          b.inGlide = false;
          b.cycleT = 0;
        }
      } else {
        // Flapping: drive a sharp sinusoidal wing beat.
        const tInFlap = b.cycleT % FLAP_PERIOD;
        // Down-stroke is faster (0..0.55 of period), up-stroke slower.
        const downFrac = 0.55;
        if (tInFlap < FLAP_PERIOD * downFrac) {
          const t01 = tInFlap / (FLAP_PERIOD * downFrac);
          b.flapAng = 0.08 + (1 - t01) * (-0.52 - 0.08); // level → −30°
        } else {
          const t01 = (tInFlap - FLAP_PERIOD * downFrac) / (FLAP_PERIOD * (1 - downFrac));
          b.flapAng = -0.52 + t01 * (0.22 + 0.52); // −30° → +13° (slight overshoot)
        }
        if (b.cycleT >= BURST_DUR) {
          b.inGlide = true;
          b.cycleT = 0;
        }
      }

      // --- Altitude wander ---
      b.altPhase += dt * 0.31;
      const altWander = Math.sin(b.altPhase) * b.altAmp;

      // --- Dive-and-rise near a carcass ---
      let diveOffset = 0;
      if (isCarcass) {
        if (b.diveT < 0) {
          // Random chance to start a dive each frame.
          if (Math.random() < DIVE_CHANCE_PER_S * dt) {
            b.diveT = 0;
            b.diveAlt = b.alt + altWander;
          }
        } else {
          b.diveT += dt;
          const diveFrac = Math.min(1, b.diveT * DIVE_SPEED);
          if (diveFrac < 1) {
            // Descending — smooth easing.
            const ease = diveFrac * diveFrac * (3 - 2 * diveFrac);
            diveOffset = -DIVE_DOWN * ease;
          } else {
            // Rising back.
            const riseT = b.diveT - 1 / DIVE_SPEED;
            const riseFrac = Math.min(1, riseT * RISE_SPEED);
            const easeR = riseFrac * riseFrac * (3 - 2 * riseFrac);
            diveOffset = -DIVE_DOWN * (1 - easeR);
            if (riseFrac >= 1) b.diveT = -1; // done
          }
        }
      } else {
        b.diveT = -1; // reset if focus changes to herd
      }

      // --- World position ---
      const cx = this.focus.x + Math.cos(b.phase) * b.ring;
      const cz = this.focus.z + Math.sin(b.phase) * b.ring;
      const cy = baseY + b.alt + altWander + diveOffset;

      this.dummy.position.set(cx, cy, cz);

      // --- Heading = orbit tangent ---
      const heading = b.phase + (b.rate > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.dummy.rotation.order = 'YXZ';
      this.dummy.rotation.y = heading;

      // --- Bank into the turn: roll proportional to centripetal acceleration ---
      // For circular orbit: a_c = v² / r ≈ (rate * ring)² / ring = rate² * ring.
      // Bank angle ≈ atan(a_c / g), clamped to ±35°.
      const aCentripetal = b.rate * b.rate * b.ring;
      const bankTarget = Math.atan2(aCentripetal, 9.8) * (b.rate > 0 ? 1 : -1);
      const bankAng = Math.max(-0.62, Math.min(0.62, bankTarget));

      // Pitch: slight nose-down in glide, nose-up on flap upstroke.
      const pitchAng = b.inGlide ? -0.04 : b.flapAng * 0.15;

      this.dummy.rotation.x = pitchAng;
      this.dummy.rotation.z = bankAng + b.flapAng * 0.06; // flapAng adds subtle roll flutter

      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    // Caw when flock is overhead and within earshot.
    this.cawT -= dt;
    if (playerDist < CAW_RANGE && this.cawT <= 0) {
      this.cawT = CAW_MIN_GAP + Math.random() * 1.2;
      this.onCaw?.(this.focus.x, this.focus.z);
    }

  }

  /** Pose a landed, hopping raven near the carcass. */
  private poseGroundBird(i: number, b: Bird, dt: number, _time: number, _baseY: number): void {
    b.hopT += dt;
    // Hop period: 0.5s per hop. Bird bobs +0.15m and back.
    const hopY = Math.abs(Math.sin(b.hopT * Math.PI * 2)) * 0.18;
    // Wander slightly around the focus.
    const offset = i * Math.PI; // two birds on opposite sides
    const gx = this.focus.x + Math.cos(offset) * 1.2;
    const gz = this.focus.z + Math.sin(offset) * 1.2;
    const groundY = this.terrain.height(gx, gz);
    this.dummy.position.set(gx, groundY + hopY, gz);
    // Face inward toward the carcass.
    const fy = Math.atan2(this.focus.x - gx, this.focus.z - gz);
    this.dummy.rotation.order = 'YXZ';
    this.dummy.rotation.set(0, fy, 0);
    // Wings folded: strong negative flapAng gives a standing-bird silhouette.
    b.flapAng += (-0.65 - b.flapAng) * Math.min(1, dt * 8);
    this.dummy.rotation.z = b.flapAng * 0.3;
    this.dummy.scale.setScalar(1);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);
  }

  /** Carcass (nearest) beats herd (densest live cluster). null = nothing in range. */
  private pickFocus(
    player: THREE.Vector3, herd: AnimalWire[], carcasses: THREE.Vector3[],
  ): Focus | null {
    let best: Focus | null = null;
    let bestScore = -Infinity;
    for (const c of carcasses) {
      const d = Math.hypot(c.x - player.x, c.z - player.z);
      if (d > SPAWN_RANGE) continue;
      const score = 1000 - d;
      if (score > bestScore) { bestScore = score; best = { x: c.x, z: c.z, isCarcass: true }; }
    }
    if (best) return best;
    let cx = 0, cz = 0, n = 0;
    for (const w of herd) {
      if (w[6] <= 0) continue; // skip dead
      const d = Math.hypot(w[2] - player.x, w[3] - player.z);
      if (d > SPAWN_RANGE) continue;
      cx += w[2]; cz += w[3]; n++;
    }
    if (n >= 3) return { x: cx / n, z: cz / n, isCarcass: false };
    return null;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}

