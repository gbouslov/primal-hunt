import * as THREE from 'three';

/** Pose states the spear system drives; the rig only animates between them. */
export type RigState = 'carry' | 'aim' | 'windup' | 'release' | 'empty' | 'recover';

/** Metres from a spear group's origin to its stone tip (along local -Z). */
export const SPEAR_TIP_OFFSET = 1.3;

const VM_SCALE = 0.38; // viewmodel spear scale — keeps every part < ~0.9m from camera
const SWAY_MAX = 0.045; // m of hand drift from fast look turns
const BOB_X = 0.012;
const BOB_Y = 0.014;

// ---------- shared spear assets (viewmodel + every projectile reuse these) ----------

interface SpearAssets {
  shaft: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  lash: THREE.BufferGeometry;
  wood: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
}

let assets: SpearAssets | null = null;

function spearAssets(): SpearAssets {
  if (assets) return assets;
  const shaft = new THREE.CylinderGeometry(0.016, 0.022, 2.1, 7);
  shaft.rotateX(-Math.PI / 2); // +Y (thin end) -> -Z, toward the tip
  const head = new THREE.OctahedronGeometry(0.09);
  head.scale(0.55, 0.2, 1.7); // knapped blade: wide-ish, flat, long
  const lash = new THREE.TorusGeometry(0.03, 0.009, 5, 10); // hole along Z = wraps shaft
  assets = {
    shaft,
    head,
    lash,
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.9 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.7, flatShading: true }),
    leather: new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 1 }),
  };
  return assets;
}

/** Flint spear along local -Z: origin at shaft centre, stone tip at z = -SPEAR_TIP_OFFSET. */
export function buildSpearMesh(): THREE.Group {
  const a = spearAssets();
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(a.shaft, a.wood);
  const head = new THREE.Mesh(a.head, a.stone);
  head.position.z = -1.15; // blade half-length 0.153 -> tip lands at -1.30
  const lashA = new THREE.Mesh(a.lash, a.leather);
  lashA.position.z = -1.02;
  const lashB = new THREE.Mesh(a.lash, a.leather);
  lashB.position.z = -0.95;
  shaft.castShadow = head.castShadow = true;
  g.add(shaft, head, lashA, lashB);
  return g;
}

// ---------- pose table (hand-group transform in camera space; -Z = forward) ----------

interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  spear: boolean;
  rate: number; // exponential blend speed (1/s); release is the 180ms snap
  bob: boolean;
}

function pose(p: [number, number, number], r: [number, number, number], spear: boolean, rate: number, bob: boolean): Pose {
  return {
    pos: new THREE.Vector3(...p),
    quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)),
    spear,
    rate,
    bob,
  };
}

const POSES: Record<RigState, Pose> = {
  carry: pose([0.33, -0.4, -0.46], [0.85, -0.12, 0.1], true, 8, true),
  aim: pose([0.27, -0.1, -0.38], [0.1, 0.04, 0], true, 12, false),
  windup: pose([0.33, -0.03, -0.18], [0.3, 0.1, 0], true, 14, false),
  release: pose([0.18, -0.18, -0.66], [-0.15, -0.06, 0], false, 26, false),
  empty: pose([0.35, -0.42, -0.44], [0.55, 0, 0.15], false, 8, true),
  recover: pose([0.33, -0.4, -0.46], [0.85, -0.12, 0.1], true, 6, true),
};

/** First-person viewmodel: tanned right forearm + fist gripping a flint spear. */
export class FPRig {
  readonly group = new THREE.Group();
  private hand = new THREE.Group();
  private spearVm: THREE.Group;
  private prevYaw = 0;
  private prevPitch = 0;
  private swayX = 0;
  private swayY = 0;
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private target = new THREE.Vector3();

  constructor(
    private camera: THREE.Camera,
    scene: THREE.Scene,
  ) {
    if (!camera.parent) scene.add(camera); // camera-children only render if the camera is in the graph
    camera.add(this.group);
    this.buildArm();
    this.spearVm = buildSpearMesh();
    this.spearVm.scale.setScalar(VM_SCALE);
    this.spearVm.position.set(0, 0.01, 0.02); // grip slightly behind shaft centre
    this.hand.add(this.spearVm);
    this.group.add(this.hand);
    const start = POSES.carry;
    this.hand.position.copy(start.pos);
    this.hand.quaternion.copy(start.quat);
    this.group.traverse((o) => {
      o.frustumCulled = false; // camera-child: stock culling misjudges it
      o.renderOrder = 20;
      if (o instanceof THREE.Mesh) o.castShadow = false; // no scaled-viewmodel shadows
    });
  }

  /** Simple but shapely arm: tapered forearm cylinder, box palm, curled fingers, thumb. */
  private buildArm(): void {
    const skin = new THREE.MeshStandardMaterial({ color: 0xb08a64, roughness: 0.85 });
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.052, 0.34, 8), skin);
    forearm.position.set(0.025, -0.11, 0.14);
    forearm.rotation.set(-0.95, 0, -0.18); // runs down-back toward an off-screen elbow
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.034, 0.105), skin);
    palm.position.set(0, -0.035, 0.01);
    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.046, 0.046), skin);
    fingers.position.set(0, 0.03, -0.022);
    fingers.rotation.x = 0.25; // curled over the shaft
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.062), skin);
    thumb.position.set(-0.042, 0.004, 0.012);
    thumb.rotation.set(0.3, 0.55, 0);
    this.hand.add(forearm, palm, fingers, thumb);
  }

  /**
   * @param state  drive from SpearSystem.rigState
   * @param bobPhase  walk-cycle phase (radians) advanced by the caller from groundSpeed
   */
  update(dt: number, state: RigState, bobPhase: number): void {
    const p = POSES[state];
    this.spearVm.visible = p.spear;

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

    const blend = 1 - Math.exp(-p.rate * dt);
    this.hand.position.lerp(this.target, blend);
    this.hand.quaternion.slerp(p.quat, blend);
  }
}

function wrapPi(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
