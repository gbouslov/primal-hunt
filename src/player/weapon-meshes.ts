import * as THREE from 'three';
import {
  buildArrowMesh, buildBareHandsVm, buildBolasMesh, buildBowVm, buildClubVm, buildHeavySpearMesh, buildTorchVm,
  buildSharpStoneMesh, buildStickMesh, buildWoodenSpearMesh, knap, sinewWrap,
} from './weapon-meshes-evo';

// Shared weapon data (kinds, defs, contracts) + procedural meshes. WeaponSystem re-exports the API parts.

/** Weapons the player can equip. Hunt mode: Digit1..Digit9/Digit0 = SLOTS. Evolution mode narrows per rung. */
export type WeaponKind =
  | 'spear' | 'atlatl' | 'sling' | 'rock'
  | 'sharpStone' | 'club' | 'torch' | 'bolas' | 'throwingStick' | 'woodenSpear' | 'heavySpear' | 'bow' | 'bareHands';

/** Legacy hunt projectiles. main.ts's DAMAGE table is exhaustive over this union — DO NOT widen. */
export type ProjectileKind = 'spear' | 'dart' | 'stone' | 'rock';
/** Evolution-mode/new-arsenal projectiles. `onHitAny` delivers the full AnyProjectileKind union. */
export type EvoProjectileKind = 'sharpStone' | 'stick' | 'woodenSpear' | 'heavySpear' | 'arrow' | 'bolas';
export type AnyProjectileKind = ProjectileKind | EvoProjectileKind;

/** Metres from a projectile group's origin to its tip along local -Z. */
export const SPEAR_TIP_OFFSET = 1.3;
export const DART_TIP_OFFSET = 0.82;
export const TIP_OFFSET: Record<AnyProjectileKind, number> = {
  spear: SPEAR_TIP_OFFSET, dart: DART_TIP_OFFSET, stone: 0.035, rock: 0.09,
  sharpStone: 0.1, stick: 0.05, woodenSpear: 1.12, heavySpear: 1.55, arrow: 0.43, bolas: 0.16,
};

/**
 * Hunt-mode arsenal (Digit1..Digit9/Digit0 + mousewheel). The lobby's chosen weapon is the
 * STARTING equip (configure({ current })); every weapon here is switchable in-game.
 * Evolution overrides the whole slot list via configure({ allowed }).
 */
export const SLOTS: WeaponKind[] = [
  'spear', 'atlatl', 'sling', 'club', 'torch', 'rock', 'throwingStick', 'woodenSpear', 'bow', 'bolas',
];

/** Per-weapon HUD copy + ammo semantics. `sticks` = thrown weapon lands retrievable;
 *  `infinite` = unlimited ammo (HUD shows ∞, never pips). Drives the truthful HUD read. */
export interface WeaponHudInfo {
  name: string; // short caps label shown by the HUD weapon panel + switch flash
  ammoLabel: string; // pip-row header (SPEARS / DARTS / STONES / …)
  infinite: boolean; // unlimited ammo → ∞ glyph, no pips
  sticks: boolean; // thrown projectile is retrievable (HUD can say RETRIEVABLE)
  melee: boolean; // pure melee — no ammo/pips, shows a swing glyph instead
}
export const WEAPON_HUD: Record<WeaponKind, WeaponHudInfo> = {
  spear: { name: 'SPEAR', ammoLabel: 'SPEARS', infinite: false, sticks: true, melee: false },
  atlatl: { name: 'ATLATL', ammoLabel: 'DARTS', infinite: false, sticks: true, melee: false },
  sling: { name: 'SLING', ammoLabel: 'STONES', infinite: true, sticks: false, melee: false },
  rock: { name: 'ROCK', ammoLabel: 'ROCKS', infinite: true, sticks: false, melee: false },
  sharpStone: { name: 'SHARP STONE', ammoLabel: 'STONES', infinite: true, sticks: false, melee: false },
  club: { name: 'CLUB', ammoLabel: 'MELEE', infinite: true, sticks: false, melee: true },
  torch: { name: 'TORCH', ammoLabel: 'LIGHT', infinite: true, sticks: false, melee: true },
  bolas: { name: 'BOLAS', ammoLabel: 'ENTANGLE', infinite: true, sticks: false, melee: false },
  throwingStick: { name: 'KYLIE', ammoLabel: 'STICKS', infinite: true, sticks: false, melee: false },
  woodenSpear: { name: 'WOOD SPEAR', ammoLabel: 'SPEARS', infinite: false, sticks: true, melee: false },
  heavySpear: { name: 'HEAVY SPEAR', ammoLabel: 'SPEARS', infinite: false, sticks: true, melee: false },
  bow: { name: 'BOW', ammoLabel: 'ARROWS', infinite: false, sticks: true, melee: false },
  bareHands: { name: 'BARE HANDS', ammoLabel: 'MELEE', infinite: true, sticks: false, melee: true },
};
/** Projectiles that stick into terrain + are retrievable (vs despawn-on-impact). */
export const PROJ_STICKS: Record<AnyProjectileKind, boolean> = {
  spear: true, dart: true, stone: false, rock: false,
  sharpStone: false, stick: false, woodenSpear: true, heavySpear: true, arrow: true, bolas: false,
};
/** Which weapon's ammo pool a retrievable projectile returns to. */
export const AMMO_WEAPON: Partial<Record<AnyProjectileKind, WeaponKind>> = {
  spear: 'spear', dart: 'atlatl', woodenSpear: 'woodenSpear', heavySpear: 'heavySpear', arrow: 'bow',
};

/** Short-range arc strike (club swing / spear jab / bare fist). Tested via MeleeIntersectFn. */
export interface MeleeDef {
  range: number; // m from the eye along the view dir
  arcRad: number; // full horizontal arc centred on the view dir, radians
  swingS: number; // total swing time; the strike lands at STRIKE_FRAC (melee.ts)
  pose: 'swing' | 'jab'; // rig anim family
}

export interface WeaponDef {
  projectile: AnyProjectileKind | null; // null = pure melee (club, bare hands)
  speed: number; // m/s (bow ignores this — see draw)
  windupS: number; // min LMB hold (while aiming) before release fires; shorter hold = cancel/jab
  cooldownS: number; // post-attack lockout
  maxCarry: number; // Infinity = unlimited ammo (also the spawn ammo when finite)
  lobUp: number; // added to dir.y before normalize — rock gets a lob
  gravity?: number; // m/s² override (arrow flies flatter at 10; default GRAVITY 16)
  spinRad?: number; // visual spin rad/s while airborne (sharp stone tumble, kylie rotor)
  curveAccel?: number; // lateral m/s² — throwing stick curves left in flight
  draw?: { minS: number; maxS: number; minSpeed: number; maxSpeed: number }; // bow draw ramp
  melee?: MeleeDef; // LMB strike, no aim needed (club, bare hands)
  jab?: MeleeDef; // RMB-hold + LMB tap released before windupS (wooden/heavy spear)
}

export const DEFS: Record<WeaponKind, WeaponDef> = {
  spear: { projectile: 'spear', speed: 38, windupS: 0, cooldownS: 0, maxCarry: 3, lobUp: 0.045, gravity: 12 },
  atlatl: { projectile: 'dart', speed: 48, windupS: 0.35, cooldownS: 0, maxCarry: 4, lobUp: 0, gravity: 12 },
  sling: { projectile: 'stone', speed: 42, windupS: 0.45, cooldownS: 1.35, maxCarry: Infinity, lobUp: 0.035, gravity: 10 },
  rock: { projectile: 'rock', speed: 18, windupS: 0, cooldownS: 0.8, maxCarry: Infinity, lobUp: 0.32, gravity: 14 },
  sharpStone: { projectile: 'sharpStone', speed: 21, windupS: 0, cooldownS: 0.85, maxCarry: Infinity, lobUp: 0.22, gravity: 14, spinRad: 9 },
  club: {
    projectile: null, speed: 0, windupS: 0, cooldownS: 0.25, maxCarry: Infinity, lobUp: 0,
    melee: { range: 2.2, arcRad: (70 * Math.PI) / 180, swingS: 0.45, pose: 'swing' },
  },
  torch: {
    projectile: null, speed: 0, windupS: 0, cooldownS: 0.25, maxCarry: Infinity, lobUp: 0,
    melee: { range: 1.8, arcRad: (64 * Math.PI) / 180, swingS: 0.42, pose: 'swing' },
  },
  throwingStick: { projectile: 'stick', speed: 34, windupS: 0.15, cooldownS: 0.65, maxCarry: Infinity, lobUp: 0.045, gravity: 11, spinRad: 14, curveAccel: 3.2 },
  bolas: { projectile: 'bolas', speed: 28, windupS: 0.25, cooldownS: 0.8, maxCarry: Infinity, lobUp: 0.065, gravity: 10, spinRad: 20 },
  woodenSpear: {
    projectile: 'woodenSpear', speed: 37, windupS: 0.2, cooldownS: 0.25, maxCarry: 3, lobUp: 0.04, gravity: 12,
    jab: { range: 1.8, arcRad: 0.5, swingS: 0.35, pose: 'jab' },
  },
  heavySpear: {
    projectile: 'heavySpear', speed: 31, windupS: 0.5, cooldownS: 0.45, maxCarry: 2, lobUp: 0.035, gravity: 13,
    jab: { range: 2.0, arcRad: 0.5, swingS: 0.4, pose: 'jab' },
  },
  bow: {
    projectile: 'arrow', speed: 64, windupS: 0.16, cooldownS: 0.28, maxCarry: 10, lobUp: 0,
    gravity: 6.5, draw: { minS: 0.16, maxS: 0.85, minSpeed: 30, maxSpeed: 64 },
  },
  bareHands: {
    projectile: null, speed: 0, windupS: 0, cooldownS: 0.15, maxCarry: Infinity, lobUp: 0,
    melee: { range: 1.2, arcRad: 0.9, swingS: 0.3, pose: 'swing' },
  },
};

/** Rung 1..11 → WeaponKind (EVOLUTION-MODE.md ladder). Rung 11 is rock-only full circle —
 *  evolution wiring should configure({ allowed: ['rock', 'bareHands'] }) on the final rung. */
export const EVOLUTION_TIERS: WeaponKind[] = [
  'rock', 'sharpStone', 'club', 'sling', 'throwingStick', 'woodenSpear',
  'spear', 'heavySpear', 'atlatl', 'bow', 'rock',
];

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
  onThrow?(kind: AnyProjectileKind, remaining: number): void;
  onStick?(point: THREE.Vector3, kind: AnyProjectileKind, remaining: number): void;
  /** Hunt path — fires ONLY for the four legacy kinds (main.ts DAMAGE indexes by this).
   *  Damage VALUES live in main.ts, keyed by kind + zone. Stones report zone 'body' (blunt). */
  onHit?(targetId: string, zone: 'head' | 'body', point: THREE.Vector3, kind: ProjectileKind): void;
  /** Fires for EVERY projectile hit incl. evolution kinds. power = bow draw01 (1 otherwise). */
  onHitAny?(targetId: string, zone: 'head' | 'body', point: THREE.Vector3, kind: AnyProjectileKind, power: number): void;
  onPickup?(kind: AnyProjectileKind, carried: number): void;
  onSwitch?(kind: WeaponKind): void;
  /** Non-sticking projectiles despawn on terrain — small dust puff hook. */
  onDust?(point: THREE.Vector3, kind: AnyProjectileKind): void;
  /** Rock landed — loud event for future aggro/distraction mechanics. */
  onDistract?(point: THREE.Vector3): void;
  /** Melee swing started (whoosh cue — club/jab/fist). */
  onMeleeSwing?(weapon: WeaponKind): void;
  /** Melee strike connected (meleeIntersect returned a target). Damage in mode wiring. */
  onMeleeHit?(targetId: string, point: THREE.Vector3, weapon: WeaponKind): void;
}

export interface WeaponOptions {
  isAimKeyDown?: () => boolean; // e.g. () => input.down('KeyF')
  isActive?: () => boolean; // e.g. () => input.locked — gates mouse input
  isKeyDown?: (code: string) => boolean; // polled with 'Digit1'.. for weapon switch
}

// ---------- shared assets (viewmodels + every projectile reuse these; never disposed) ----------

type Geo = THREE.BufferGeometry;
type Mat = THREE.MeshStandardMaterial;
interface Assets {
  spearShaft: Geo; spearHead: Geo; lash: Geo; dartShaft: Geo; dartHead: Geo; fletch: Geo;
  board: Geo; spur: Geo; cord: Geo; pouch: Geo; stone: Geo; rock: Geo;
  wood: Mat; pale: Mat; flint: Mat; leather: Mat; granite: Mat;
}

let assets: Assets | null = null;

/** Wood grain: knotted-pine diff+rough maps (CC0, public/assets) tinted per material. */
function grainTex(file: string, srgb: boolean): THREE.Texture {
  const t = new THREE.TextureLoader().load(`/assets/textures/knotted_pine_bark/${file}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.35, 0.7); // stretched along the shaft = grain, not bark chips
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function a(): Assets {
  if (assets) return assets;
  const map = grainTex('knotted_pine_bark_diff_2k.jpg', true);
  const roughnessMap = grainTex('knotted_pine_bark_rough_2k.jpg', false);
  const spearShaft = new THREE.CylinderGeometry(0.016, 0.022, 2.1, 7);
  spearShaft.rotateX(-Math.PI / 2); // +Y (thin end) -> -Z, toward the tip
  const spearHead = knap(new THREE.OctahedronGeometry(0.09, 1), 0.014);
  spearHead.scale(0.55, 0.2, 1.7); // knapped blade: wide-ish, flat, long
  const dartShaft = new THREE.CylinderGeometry(0.009, 0.012, 1.5, 6);
  dartShaft.rotateX(-Math.PI / 2);
  const dartHead = knap(new THREE.OctahedronGeometry(0.055, 1), 0.008);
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
    stone: knap(new THREE.IcosahedronGeometry(0.035, 1), 0.006), // river-worn, not gem-cut
    rock: knap(new THREE.DodecahedronGeometry(0.09, 1), 0.016),
    // grain map tinted two ways = tone variation between shafts; flint roughness tightened
    wood: new THREE.MeshStandardMaterial({ color: 0x9b7a52, roughness: 1, map, roughnessMap }),
    pale: new THREE.MeshStandardMaterial({ color: 0xc4a36e, roughness: 0.9, map, roughnessMap }),
    flint: new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.55, flatShading: true }),
    leather: new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 1 }),
    granite: new THREE.MeshStandardMaterial({ color: 0x7d776c, roughness: 0.95, flatShading: true }),
  };
  return assets;
}

/** Shared material singletons for weapon-meshes-evo.ts — never disposed. */
export function weaponMats(): Pick<Assets, 'wood' | 'pale' | 'flint' | 'leather' | 'granite'> {
  const x = a();
  return { wood: x.wood, pale: x.pale, flint: x.flint, leather: x.leather, granite: x.granite };
}

export function shadowed(g: THREE.Group): THREE.Group {
  g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
  return g;
}

// ---------- projectiles (fly along local -Z; tip at -TIP_OFFSET[kind]) ----------

/** Flint spear: origin at shaft centre, stone tip at z = -SPEAR_TIP_OFFSET. */
export function buildSpearMesh(): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(a().spearShaft, a().wood);
  const head = new THREE.Mesh(a().spearHead, a().flint);
  head.position.z = -1.15; // blade half-length 0.153 -> tip lands at -1.30
  const grip = new THREE.Mesh(a().lash, a().leather); // worn leather wrap at the balance point
  grip.position.z = 0.05;
  grip.scale.setScalar(1.15);
  g.add(shaft, head, grip, sinewWrap(-0.96, 4)); // sinew binds blade to shaft
  return shadowed(g);
}

/** Atlatl dart: thinner/lighter than a spear, feather vanes at the rear. */
export function buildDartMesh(): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(a().dartShaft, a().pale);
  const head = new THREE.Mesh(a().dartHead, a().flint);
  head.position.z = -0.73; // half-length 0.088 -> tip ~ -0.82
  g.add(sinewWrap(-0.64, 2, 0.55)); // point binding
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

const PROJ_BUILD: Record<AnyProjectileKind, () => THREE.Group> = {
  spear: buildSpearMesh, dart: buildDartMesh, stone: buildStoneMesh, rock: buildRockMesh,
  sharpStone: buildSharpStoneMesh, stick: buildStickMesh, woodenSpear: buildWoodenSpearMesh,
  heavySpear: buildHeavySpearMesh, arrow: buildArrowMesh, bolas: buildBolasMesh,
};

export function buildProjectileMesh(kind: AnyProjectileKind): THREE.Group { return PROJ_BUILD[kind](); }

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

const HELD_BUILD: Record<WeaponKind, () => THREE.Group> = {
  spear: buildSpearMesh, atlatl: buildAtlatlVm, sling: buildSlingVm, rock: buildRockMesh,
  sharpStone: buildSharpStoneMesh, club: buildClubVm, torch: buildTorchVm, throwingStick: buildStickMesh,
  bolas: buildBolasMesh, woodenSpear: buildWoodenSpearMesh, heavySpear: buildHeavySpearMesh,
  bow: buildBowVm, bareHands: buildBareHandsVm,
};

/** Held mesh for a weapon slot (built once per FPRig, kept and toggled). */
export function buildHeldVm(weapon: WeaponKind): THREE.Group { return HELD_BUILD[weapon](); }
