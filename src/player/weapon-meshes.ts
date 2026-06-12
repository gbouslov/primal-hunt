import * as THREE from 'three';

// Shared weapon data (kinds, defs, contracts) + procedural meshes. WeaponSystem re-exports the API parts.

/** Weapons the player can equip (Digit1..Digit4). */
export type WeaponKind = 'spear' | 'atlatl' | 'sling' | 'rock';
/** What actually flies. Damage tables in main.ts key off this + zone. */
export type ProjectileKind = 'spear' | 'dart' | 'stone' | 'rock';

/** Metres from a projectile group's origin to its tip along local -Z. */
export const SPEAR_TIP_OFFSET = 1.3;
export const DART_TIP_OFFSET = 0.82;
export const TIP_OFFSET: Record<ProjectileKind, number> = {
  spear: SPEAR_TIP_OFFSET,
  dart: DART_TIP_OFFSET,
  stone: 0.035,
  rock: 0.09,
};

/** Digit1..Digit4 slot order. */
export const SLOTS: WeaponKind[] = ['spear', 'atlatl', 'sling', 'rock'];
/** Projectiles that stick into terrain + are retrievable (vs despawn-on-impact). */
export const PROJ_STICKS: Record<ProjectileKind, boolean> = { spear: true, dart: true, stone: false, rock: false };
/** Which weapon's ammo pool a retrievable projectile returns to. */
export const AMMO_WEAPON: Partial<Record<ProjectileKind, WeaponKind>> = { spear: 'spear', dart: 'atlatl' };

export interface WeaponDef {
  projectile: ProjectileKind;
  speed: number; // m/s
  windupS: number; // min LMB hold (while aiming) before release fires; shorter hold = cancel
  cooldownS: number; // post-throw lockout (sling = pebble reload, rock = re-grab)
  maxCarry: number; // Infinity = unlimited ammo
  lobUp: number; // added to dir.y before normalize — rock gets a lob
}

export const DEFS: Record<WeaponKind, WeaponDef> = {
  spear: { projectile: 'spear', speed: 26, windupS: 0, cooldownS: 0, maxCarry: 3, lobUp: 0 },
  atlatl: { projectile: 'dart', speed: 38, windupS: 0.5, cooldownS: 0, maxCarry: 4, lobUp: 0 },
  sling: { projectile: 'stone', speed: 30, windupS: 0.8, cooldownS: 2.2, maxCarry: Infinity, lobUp: 0 },
  rock: { projectile: 'rock', speed: 14, windupS: 0, cooldownS: 1, maxCarry: Infinity, lobUp: 0.35 },
};

/** Result the herd/orchestrator returns from an intersect query (same shape as SpearHit). */
export interface WeaponHit {
  hit: boolean;
  point: THREE.Vector3; // world-space impact
  targetId: string;
  zone: 'head' | 'body';
}

/** Segment test vs dynamic targets. Segments are <= ~2cm; must be cheap. UNCHANGED from SpearSystem. */
export type IntersectFn = (from: THREE.Vector3, to: THREE.Vector3) => WeaponHit | null;

export interface WeaponCallbacks {
  onThrow?(kind: ProjectileKind, remaining: number): void;
  onStick?(point: THREE.Vector3, kind: ProjectileKind, remaining: number): void;
  /** Damage VALUES live in main.ts, keyed by kind + zone. Stones always report zone 'body' (blunt). */
  onHit?(targetId: string, zone: 'head' | 'body', point: THREE.Vector3, kind: ProjectileKind): void;
  onPickup?(kind: ProjectileKind, carried: number): void;
  onSwitch?(kind: WeaponKind): void;
  /** Stones/rocks despawn on impact — small dust puff hook. */
  onDust?(point: THREE.Vector3, kind: 'stone' | 'rock'): void;
  /** Rock landed — loud event for future aggro/distraction mechanics. */
  onDistract?(point: THREE.Vector3): void;
}

export interface WeaponOptions {
  isAimKeyDown?: () => boolean; // e.g. () => input.down('KeyF')
  isActive?: () => boolean; // e.g. () => input.locked — gates mouse input
  isKeyDown?: (code: string) => boolean; // polled with 'Digit1'..'Digit4' for weapon switch
}

// ---------- shared assets (viewmodels + every projectile reuse these; never disposed) ----------

interface Assets {
  spearShaft: THREE.BufferGeometry;
  spearHead: THREE.BufferGeometry;
  lash: THREE.BufferGeometry;
  dartShaft: THREE.BufferGeometry;
  dartHead: THREE.BufferGeometry;
  fletch: THREE.BufferGeometry;
  board: THREE.BufferGeometry;
  spur: THREE.BufferGeometry;
  cord: THREE.BufferGeometry;
  pouch: THREE.BufferGeometry;
  stone: THREE.BufferGeometry;
  rock: THREE.BufferGeometry;
  wood: THREE.MeshStandardMaterial;
  pale: THREE.MeshStandardMaterial;
  flint: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  granite: THREE.MeshStandardMaterial;
}

let assets: Assets | null = null;

function a(): Assets {
  if (assets) return assets;
  const spearShaft = new THREE.CylinderGeometry(0.016, 0.022, 2.1, 7);
  spearShaft.rotateX(-Math.PI / 2); // +Y (thin end) -> -Z, toward the tip
  const spearHead = new THREE.OctahedronGeometry(0.09);
  spearHead.scale(0.55, 0.2, 1.7); // knapped blade: wide-ish, flat, long
  const dartShaft = new THREE.CylinderGeometry(0.009, 0.012, 1.5, 6);
  dartShaft.rotateX(-Math.PI / 2);
  const dartHead = new THREE.OctahedronGeometry(0.055);
  dartHead.scale(0.5, 0.18, 1.6);
  assets = {
    spearShaft,
    spearHead,
    lash: new THREE.TorusGeometry(0.03, 0.009, 5, 10), // hole along Z = wraps shaft
    dartShaft,
    dartHead,
    fletch: new THREE.BoxGeometry(0.004, 0.05, 0.14),
    board: new THREE.BoxGeometry(0.05, 0.02, 0.5),
    spur: new THREE.BoxGeometry(0.018, 0.034, 0.045),
    cord: new THREE.CylinderGeometry(0.0045, 0.0045, 0.5, 4),
    pouch: new THREE.SphereGeometry(0.05, 7, 5).scale(1, 0.45, 1.4),
    stone: new THREE.IcosahedronGeometry(0.035, 0),
    rock: new THREE.DodecahedronGeometry(0.09, 0),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.9 }),
    pale: new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.85 }),
    flint: new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.7, flatShading: true }),
    leather: new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 1 }),
    granite: new THREE.MeshStandardMaterial({ color: 0x7d776c, roughness: 0.95, flatShading: true }),
  };
  return assets;
}

function shadowed(g: THREE.Group): THREE.Group {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });
  return g;
}

// ---------- projectiles (fly along local -Z; tip at -TIP_OFFSET[kind]) ----------

/** Flint spear: origin at shaft centre, stone tip at z = -SPEAR_TIP_OFFSET. */
export function buildSpearMesh(): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(a().spearShaft, a().wood);
  const head = new THREE.Mesh(a().spearHead, a().flint);
  head.position.z = -1.15; // blade half-length 0.153 -> tip lands at -1.30
  const lashA = new THREE.Mesh(a().lash, a().leather);
  lashA.position.z = -1.02;
  const lashB = new THREE.Mesh(a().lash, a().leather);
  lashB.position.z = -0.95;
  g.add(shaft, head, lashA, lashB);
  return shadowed(g);
}

/** Atlatl dart: thinner/lighter than a spear, feather vanes at the rear. */
export function buildDartMesh(): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(a().dartShaft, a().pale);
  const head = new THREE.Mesh(a().dartHead, a().flint);
  head.position.z = -0.73; // half-length 0.088 -> tip ~ -0.82
  const vaneA = new THREE.Mesh(a().fletch, a().leather);
  vaneA.position.set(0, 0, 0.66);
  vaneA.rotation.z = 0.7;
  const vaneB = new THREE.Mesh(a().fletch, a().leather);
  vaneB.position.set(0, 0, 0.66);
  vaneB.rotation.z = -0.7;
  g.add(shaft, head, vaneA, vaneB);
  return shadowed(g);
}

/** Sling stone: small knuckle-sized pebble. */
export function buildStoneMesh(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(a().stone, a().granite));
  return shadowed(g);
}

/** Thrown rock: fist-sized, loud on landing. */
export function buildRockMesh(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(a().rock, a().granite));
  return shadowed(g);
}

export function buildProjectileMesh(kind: ProjectileKind): THREE.Group {
  if (kind === 'spear') return buildSpearMesh();
  if (kind === 'dart') return buildDartMesh();
  if (kind === 'stone') return buildStoneMesh();
  return buildRockMesh();
}

// ---------- held viewmodels (camera-space; FPRig scales + poses them) ----------

/** Atlatl board in hand, dart nocked on top against the rear spur. */
function buildAtlatlVm(): THREE.Group {
  const g = new THREE.Group();
  const board = new THREE.Mesh(a().board, a().wood);
  const spur = new THREE.Mesh(a().spur, a().wood);
  spur.position.set(0, 0.025, 0.235);
  const grip = new THREE.Mesh(a().lash, a().leather);
  grip.position.z = -0.18;
  const dart = buildDartMesh();
  dart.position.set(0, 0.045, -0.12); // nocked: butt at the spur, tip well forward
  g.add(board, spur, grip, dart);
  return g;
}

/** Sling: origin at the gripped cord ends; pouch + stone dangle 0.5m below.
 *  FPRig whirls the whole group around local X by spinPhase during windup. */
function buildSlingVm(): THREE.Group {
  const g = new THREE.Group();
  for (const x of [-0.016, 0.016]) {
    const cord = new THREE.Mesh(a().cord, a().leather);
    cord.position.set(x, -0.25, 0);
    g.add(cord);
  }
  const pouch = new THREE.Mesh(a().pouch, a().leather);
  pouch.position.y = -0.5;
  const stone = new THREE.Mesh(a().stone, a().granite);
  stone.position.y = -0.485;
  g.add(pouch, stone);
  return g;
}

/** Held mesh for a weapon slot (built once per FPRig, kept and toggled). */
export function buildHeldVm(weapon: WeaponKind): THREE.Group {
  if (weapon === 'spear') return buildSpearMesh();
  if (weapon === 'atlatl') return buildAtlatlVm();
  if (weapon === 'sling') return buildSlingVm();
  return buildRockMesh();
}
