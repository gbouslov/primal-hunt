import * as THREE from 'three';
import { buildHeldVm, type WeaponKind } from './weapon-meshes';

// Back-compat: spear.ts (legacy SpearSystem) + any stuck-in-animal visual import these here.
export { buildSpearMesh, SPEAR_TIP_OFFSET } from './weapon-meshes';

/** Pose states the weapon system drives; the rig only animates between them.
 *  'swing'/'jab' are melee strike poses (club arc / spear thrust). */
export type RigState =
  | 'carry' | 'aim' | 'windup' | 'release' | 'empty' | 'recover' | 'switch' | 'reload'
  | 'swing' | 'jab';

const SWAY_MAX = 0.045; // m of hand drift from fast look turns
const BOB_X = 0.012;
const BOB_Y = 0.014;
const SPIN_RADIUS = 0.02; // m of circular hand motion while the sling whirls
const OFFHAND_RATE = 8; // blend speed for the left arm sliding in/out of frame
const OFFHAND_OUT = new THREE.Vector3(-0.55, -0.75, -0.45); // parked below the frame edge
const NOCK_DRAW = 0.3; // bow-local +Z arrow slide at full draw (drawPhase 1)
const FUR_BANDS = 4; // pelt bands per forearm — species look (hidden in hunt mode)
const TRAIL_SEGS = 10; // swing-arc ribbon samples (camera-local space)
const TRAIL_FADE_S = 0.09; // 90ms fade per sample
const TIP_LOCAL = new THREE.Vector3(0, 0.04, -0.5); // weapon-tip offset in hand space

/** Viewmodel scale per weapon — keeps every part < ~0.9m from the camera. */
const VM_SCALE: Record<WeaponKind, number> = {
  spear: 0.38, atlatl: 0.42, sling: 0.55, rock: 0.85,
  sharpStone: 0.8, club: 0.5, throwingStick: 0.5, woodenSpear: 0.4,
  heavySpear: 0.32, bow: 0.5, bareHands: 1,
};

/** Where the left hand settles for two-handed poses (atlatl nock, sling spin, bow grip). */
const OFFHAND_IN: Partial<Record<WeaponKind, THREE.Vector3>> = {
  atlatl: new THREE.Vector3(-0.26, -0.3, -0.44),
  sling: new THREE.Vector3(-0.3, -0.34, -0.46),
  bow: new THREE.Vector3(-0.04, -0.26, -0.5),
  heavySpear: new THREE.Vector3(-0.22, -0.32, -0.52),
};

// ---------- pose table (hand-group transform in camera space; -Z = forward) ----------

interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  held: boolean; // is the weapon mesh visible in this state
  rate: number; // exponential blend speed (1/s); release is the 180ms snap
  bob: boolean;
  offhand: boolean; // bring the left arm into frame (two-handed pose)
}

function pose(
  p: [number, number, number],
  r: [number, number, number],
  held: boolean,
  rate: number,
  bob: boolean,
  offhand = false,
): Pose {
  return {
    pos: new THREE.Vector3(...p),
    quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)),
    held,
    rate,
    bob,
    offhand,
  };
}

// Carry/empty/recover sit at y ~= -0.3 (frame bottom edge at z -0.46 is y -0.33, FOV 72):
// palm + fingers + forearm top stay in frame bottom-right — arms visible, not just the weapon.
const BASE: Record<RigState, Pose> = {
  carry: pose([0.31, -0.3, -0.46], [0.85, -0.12, 0.1], true, 8, true),
  aim: pose([0.27, -0.1, -0.38], [0.1, 0.04, 0], true, 12, false),
  windup: pose([0.33, -0.03, -0.18], [0.3, 0.1, 0], true, 14, false),
  release: pose([0.18, -0.18, -0.66], [-0.15, -0.06, 0], false, 26, false),
  empty: pose([0.33, -0.32, -0.44], [0.55, 0, 0.15], false, 8, true),
  recover: pose([0.31, -0.3, -0.46], [0.85, -0.12, 0.1], true, 6, true),
  switch: pose([0.3, -0.72, -0.34], [1.35, -0.1, 0.2], true, 11, false), // lowered off-screen
  reload: pose([0.36, -0.58, -0.3], [1.1, -0.25, 0.25], true, 7, true), // crouch-pick a pebble
  swing: pose([-0.04, -0.16, -0.52], [-0.5, -0.45, -0.5], true, 20, false), // whipped across the frame
  jab: pose([0.24, -0.2, -0.68], [0.12, 0.02, 0], true, 24, false), // thrust out, snap back
};

/** Per-weapon pose overrides; anything missing falls back to BASE. */
const OVERRIDES: Partial<Record<WeaponKind, Partial<Record<RigState, Pose>>>> = {
  atlatl: {
    carry: pose([0.32, -0.32, -0.5], [0.7, -0.15, 0.12], true, 8, true),
    aim: pose([0.3, -0.12, -0.4], [0.05, 0.06, 0], true, 12, false, true), // off-hand steadies the dart
    windup: pose([0.37, 0.07, -0.1], [0.55, 0.16, 0], true, 9, false, true), // long overhead draw
    release: pose([0.15, -0.14, -0.7], [-0.28, -0.08, 0], false, 26, false),
  },
  sling: {
    carry: pose([0.34, -0.32, -0.4], [0.45, -0.1, 0.08], true, 8, true),
    aim: pose([0.32, -0.2, -0.36], [0.15, 0, 0], true, 10, false),
    windup: pose([0.3, 0.14, -0.32], [0, 0, 0], true, 10, false, true), // raised; whirl = spinPhase
    release: pose([0.2, -0.1, -0.6], [-0.3, 0, 0], false, 24, false),
  },
  rock: {
    carry: pose([0.32, -0.28, -0.42], [0.4, -0.1, 0.05], true, 8, true),
    aim: pose([0.3, -0.08, -0.34], [0.2, 0.05, 0], true, 12, false),
    windup: pose([0.36, 0.05, -0.14], [0.5, 0.12, 0], true, 14, false),
    release: pose([0.16, -0.16, -0.62], [-0.2, -0.05, 0], false, 26, false),
  },
  club: {
    carry: pose([0.34, -0.24, -0.46], [1.05, -0.2, 0.15], true, 8, true), // rested on the shoulder
    swing: pose([-0.08, -0.14, -0.5], [-0.55, -0.5, -0.55], true, 18, false),
  },
  throwingStick: {
    windup: pose([0.38, -0.02, -0.2], [0.45, 0.35, 0.3], true, 12, false), // cocked across the body
  },
  heavySpear: {
    aim: pose([0.3, -0.14, -0.44], [0.08, 0.05, 0], true, 10, false, true), // two-handed heft
    windup: pose([0.36, 0.08, -0.12], [0.6, 0.15, 0], true, 7, false, true), // slow 0.7s shoulder
  },
  bow: {
    carry: pose([0.18, -0.3, -0.5], [0.5, -0.3, 0.35], true, 8, true), // canted at the hip
    aim: pose([0.02, -0.14, -0.5], [0.05, -0.14, 0.12], true, 12, false, true), // raised, off-hand on grip
    windup: pose([0.03, -0.12, -0.48], [0.05, -0.12, 0.1], true, 10, false, true), // drawing
    release: pose([0.04, -0.1, -0.5], [0, -0.1, 0.08], true, 22, false, true), // bow STAYS in hand
    recover: pose([0.1, -0.2, -0.5], [0.25, -0.2, 0.2], true, 6, true, true),
    empty: pose([0.18, -0.3, -0.5], [0.5, -0.3, 0.35], true, 8, true), // quiver dry, bow still held
  },
};

/** Species-feel hook (EVOLUTION-MODE.md): pelt recedes + arms rescale as you climb rungs. */
export interface SpeciesLook {
  furCoverage: number; // 0..1 — forearm pelt bands shown (1 = full pelt, 0 = bare; hunt default 0)
  armScale: number; // early rungs ~0.9, sapiens 1
  skinTone: THREE.Color | number;
}

/**
 * First-person viewmodel: muscular tanned arms gripping the active weapon.
 * FOV-72 check: parts at 0.35-0.55m fill ~15-25% of frame height (frame = 1.45 * dist;
 * 0.5m forearm + 0.13m dia at ~0.45m -> ~0.65m frame -> forearm spans ~20%+).
 */
export class FPRig {
  readonly group = new THREE.Group();
  private hand = new THREE.Group(); // right hand: grip arm + weapon
  private offHand = new THREE.Group(); // left arm: slides in for two-handed poses
  private vms = new Map<WeaponKind, THREE.Group>();
  private skin = new THREE.MeshStandardMaterial({ color: 0xb08a64, roughness: 0.85 });
  private fur = new THREE.MeshStandardMaterial({ color: 0x5a4530, roughness: 1 });
  private furBands: THREE.Mesh[] = [];
  private armR: THREE.Group;
  private armL: THREE.Group;
  private prevYaw = 0;
  private prevPitch = 0;
  private swayX = 0;
  private swayY = 0;
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private target = new THREE.Vector3();
  private offTarget = new THREE.Vector3();
  // swing arc trail (additive ribbon following the weapon tip)
  private trail: THREE.Mesh;
  private trailMat: THREE.MeshBasicMaterial;
  private trailPts: THREE.Vector3[] = [];
  private trailAge: number[] = [];
  private trailActive = false;

  constructor(
    private camera: THREE.Camera,
    scene: THREE.Scene,
  ) {
    if (!camera.parent) scene.add(camera); // camera-children only render if the camera is in the graph
    camera.add(this.group);
    this.armR = this.buildArm();
    this.hand.add(this.armR);
    this.armL = this.buildArm();
    this.armL.scale.x = -1; // three flips frontFace on negative determinants — safe mirror
    this.offHand.add(this.armL);
    this.offHand.position.copy(OFFHAND_OUT);
    this.offHand.rotation.set(0.5, 0.25, -0.15);
    this.group.add(this.hand, this.offHand);
    // Swing trail lives in the group (camera space) so it tracks head movement.
    this.trailMat = new THREE.MeshBasicMaterial({
      color: 0xe8e2d4, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    });
    const tgeo = new THREE.BufferGeometry();
    tgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_SEGS * 2 * 3), 3));
    tgeo.setIndex(buildStripIndex(TRAIL_SEGS));
    this.trail = new THREE.Mesh(tgeo, this.trailMat);
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 21;
    this.trail.visible = false;
    for (let i = 0; i < TRAIL_SEGS; i++) { this.trailPts.push(new THREE.Vector3()); this.trailAge.push(1); }
    this.group.add(this.trail);
    this.vm('spear'); // pre-build the default weapon
    const start = BASE.carry;
    this.hand.position.copy(start.pos);
    this.hand.quaternion.copy(start.quat);
    this.setupVm(this.group);
  }

  /** Customization hook: re-tints both arms (shared skin material). */
  setSkinTone(color: THREE.Color | number): void {
    this.skin.color.set(color);
  }

  /** Evolution hook: pelt bands recede elbow-ward as furCoverage drops; arms rescale + re-tint. */
  setSpeciesLook(look: SpeciesLook): void {
    this.skin.color.set(look.skinTone);
    const s = look.armScale;
    this.armR.scale.set(s, s, s);
    this.armL.scale.set(-s, s, s); // keep the mirror
    const n = Math.round(THREE.MathUtils.clamp(look.furCoverage, 0, 1) * FUR_BANDS);
    for (const b of this.furBands) b.visible = (b.userData.band as number) < n;
  }

  /** Big readable arm: thick forearm, fur wrist-wrap, wide palm, two bent finger rows, thumb.
   *  No bicep mass — anything past z rel +0.3 crosses the 0.1m near plane in aim poses. */
  private buildArm(): THREE.Group {
    const g = new THREE.Group();
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.068, 0.4, 10), this.skin);
    forearm.position.set(0.03, -0.12, 0.14);
    forearm.rotation.set(-0.95, 0, -0.2); // runs down-back toward an off-screen elbow
    // Pelt bands ride the forearm (local +Y = wrist). band 0 = elbow-most = last to recede.
    for (let i = 0; i < FUR_BANDS; i++) {
      const r = 0.072 - i * 0.005;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.008, r, 0.105, 9), this.fur);
      band.position.y = -0.17 + i * 0.105;
      band.visible = false; // hunt mode: bare arms + wrist wrap only
      band.userData.band = i;
      forearm.add(band);
      this.furBands.push(band);
    }
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.064, 0.1, 9), this.fur);
    wrap.position.set(0.012, -0.07, 0.07);
    wrap.rotation.set(-0.95, 0, -0.2); // fur band hugging the wrist
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.04, 0.12), this.skin);
    palm.position.set(0, -0.04, 0.01);
    const knuckles = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.05, 0.052), this.skin);
    knuckles.position.set(0, 0.032, -0.026);
    knuckles.rotation.x = 0.3; // curled over the shaft
    const fingertips = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.046, 0.046), this.skin);
    fingertips.position.set(0, 0.052, -0.062);
    fingertips.rotation.x = 0.95; // second bend — grip silhouette
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.072), this.skin);
    thumb.position.set(-0.05, 0.002, 0.014);
    thumb.rotation.set(0.3, 0.55, 0);
    g.add(forearm, wrap, palm, knuckles, fingertips, thumb);
    return g;
  }

  /** Camera-child render fixes: no frustum culling, late renderOrder, no shadows. */
  private setupVm(root: THREE.Object3D): void {
    root.traverse((o) => {
      o.frustumCulled = false; // camera-child: stock culling misjudges it
      o.renderOrder = 20;
      if (o instanceof THREE.Mesh) o.castShadow = false; // no scaled-viewmodel shadows
    });
  }

  private vm(weapon: WeaponKind): THREE.Group {
    let g = this.vms.get(weapon);
    if (g) return g;
    g = buildHeldVm(weapon);
    g.scale.setScalar(VM_SCALE[weapon]);
    if (weapon === 'spear') g.position.set(0, 0.01, 0.02); // grip slightly behind shaft centre
    if (weapon === 'sling') g.position.set(0, 0.02, -0.01); // cord ends pinched in the fist
    if (weapon === 'rock' || weapon === 'sharpStone') g.position.set(0, 0.025, -0.015); // cupped
    this.hand.add(g);
    this.setupVm(g);
    this.vms.set(weapon, g);
    return g;
  }

  /**
   * @param state  drive from WeaponSystem.rigState (or legacy SpearSystem.rigState)
   * @param bobPhase  walk-cycle phase (radians) advanced by the caller from groundSpeed
   * @param weapon  drive from WeaponSystem.currentWeapon (defaults to spear for legacy callers)
   * @param spinPhase  drive from WeaponSystem.spinPhase — sling whirl (radians) OR bow draw 0..1
   */
  update(dt: number, state: RigState, bobPhase: number, weapon: WeaponKind = 'spear', spinPhase = 0): void {
    const p = OVERRIDES[weapon]?.[state] ?? BASE[state];
    const held = this.vm(weapon);
    for (const [w, g] of this.vms) g.visible = w === weapon && p.held;
    held.rotation.x = weapon === 'sling' && spinPhase > 0 ? spinPhase : 0;
    if (weapon === 'bow') {
      const nock = held.getObjectByName('nock');
      if (nock) {
        nock.visible = state !== 'release' && state !== 'recover' && state !== 'empty';
        nock.position.z = state === 'windup' ? spinPhase * NOCK_DRAW : 0; // arrow slides to the cheek
      }
    }

    // look-velocity sway: derive yaw/pitch rates from the camera quaternion
    this.euler.setFromQuaternion(this.camera.quaternion);
    if (dt > 0) {
      const dYaw = wrapPi(this.euler.y - this.prevYaw) / dt;
      const dPitch = (this.euler.x - this.prevPitch) / dt;
      const k = Math.min(dt * 10, 1);
      this.swayX += (THREE.MathUtils.clamp(dYaw * 0.012, -SWAY_MAX, SWAY_MAX) - this.swayX) * k;
      this.swayY += (THREE.MathUtils.clamp(-dPitch * 0.01, -SWAY_MAX, SWAY_MAX) - this.swayY) * k;
    }
    this.prevYaw = this.euler.y;
    this.prevPitch = this.euler.x;

    this.target.copy(p.pos);
    this.target.x += this.swayX + (p.bob ? Math.sin(bobPhase) * BOB_X : 0);
    this.target.y += this.swayY - (p.bob ? (1 - Math.abs(Math.cos(bobPhase))) * BOB_Y : 0);
    if (weapon === 'sling' && spinPhase > 0) {
      // small circular hand motion synced to the whirl
      this.target.x += Math.sin(spinPhase) * SPIN_RADIUS;
      this.target.y += Math.cos(spinPhase) * SPIN_RADIUS;
    }

    const blend = 1 - Math.exp(-p.rate * dt);
    this.hand.position.lerp(this.target, blend);
    this.hand.quaternion.slerp(p.quat, blend);

    // left arm slides in for two-handed poses, parks below the frame otherwise
    this.offTarget.copy(p.offhand ? (OFFHAND_IN[weapon] ?? OFFHAND_OUT) : OFFHAND_OUT);
    this.offHand.position.lerp(this.offTarget, 1 - Math.exp(-OFFHAND_RATE * dt));

    this.updateTrail(dt, state === 'swing' || state === 'jab');
  }

  /** Additive ribbon that streaks from the weapon tip while swinging, then fades. */
  private updateTrail(dt: number, swinging: boolean): void {
    if (swinging && !this.trailActive) {
      this.trail.visible = true; // fresh swing — start emitting
    }
    this.trailActive = swinging;
    if (!this.trail.visible) return;
    for (let i = 0; i < TRAIL_SEGS; i++) this.trailAge[i] += dt; // every sample ages
    if (swinging) { // shift history back, emit fresh tip at slot 0
      for (let i = TRAIL_SEGS - 1; i > 0; i--) { this.trailPts[i].copy(this.trailPts[i - 1]); this.trailAge[i] = this.trailAge[i - 1]; }
      this.hand.updateMatrix();
      this.trailPts[0].copy(TIP_LOCAL).applyMatrix4(this.hand.matrix);
      this.trailAge[0] = 0;
    }
    const pos = this.trail.geometry.attributes.position as THREE.BufferAttribute;
    let maxAlpha = 0;
    for (let i = 0; i < TRAIL_SEGS; i++) {
      const a = Math.max(0, 1 - this.trailAge[i] / TRAIL_FADE_S);
      maxAlpha = Math.max(maxAlpha, a);
      const w = 0.012 * a; // ribbon half-width tapers with age
      const p = this.trailPts[i];
      pos.setXYZ(i * 2, p.x - w, p.y + w, p.z);
      pos.setXYZ(i * 2 + 1, p.x + w, p.y - w, p.z);
    }
    pos.needsUpdate = true;
    this.trailMat.opacity = maxAlpha * 0.6;
    if (maxAlpha <= 0.01) this.trail.visible = false;
  }
}

/** Triangle-strip index for a 2×n ribbon. */
function buildStripIndex(segs: number): THREE.BufferAttribute {
  const idx: number[] = [];
  for (let i = 0; i < segs - 1; i++) {
    const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
    idx.push(a, b, c, b, d, c);
  }
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}
function wrapPi(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
