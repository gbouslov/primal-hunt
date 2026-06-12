// Wire protocol for Primal Hunt P2P sessions.
// Hot-path messages (inputs ~30Hz, snapshots 15Hz) use compact tuples;
// lobby traffic uses readable objects. All payloads are Trystero-JSON-safe.

export type Species = 'sapiens' | 'neanderthal';
export type Anim = 'idle' | 'walk' | 'run' | 'throw';
export type AnimalKind = 'mammoth' | 'deer' | 'wolf';

export const ANIMS: readonly Anim[] = ['idle', 'walk', 'run', 'throw'];
export const ANIMAL_KINDS: readonly AnimalKind[] = ['mammoth', 'deer', 'wolf'];

/** Starting weapon of choice. (Weapons agent: keep this union in sync with spear/atlatl/sling systems.) */
export type WeaponKind = 'spear' | 'atlatl' | 'sling';
export const WEAPON_KINDS: readonly WeaponKind[] = ['spear', 'atlatl', 'sling'];

/**
 * Canonical character-appearance schema — mirrors the src/entities/caveman.ts
 * Caveman constructor arg. JSON-safe; broadcast in lobby hello/update messages.
 */
export type CavemanAppearance = {
  species: Species;
  gender: 'male' | 'female';
  skinTone: number; // 0–4 index into the per-species ramp (see src/ui/char-preview.ts SKIN_RAMPS)
  hairColor?: 'black' | 'brown' | 'red' | 'grey'; // default: species-typical
  warpaint?: 'none' | 'ochre' | 'ash';
};

// appearance/loadout are optional at the wire level (older peers / interim main.ts
// literals stay valid) but the lobby always fills them — see Session in src/ui/lobby.ts.
export type PlayerProfile = {
  id: string;
  name: string;
  species: Species;
  appearance?: CavemanAppearance;
  loadout?: WeaponKind;
};

export type PlayerState = {
  id: string;
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  anim: Anim;
  species: Species;
  name: string;
};

/** [id, x, y, z, yaw, pitch, animIndex] — species/name are lobby-static. */
export type PlayerWire = [string, number, number, number, number, number, number];

/** Client → host. */
export type InputCmd = {
  seq: number;
  moveX: number; moveZ: number; // wish direction, -1..1
  yaw: number; pitch: number;
  sprint: boolean;
  throwing: boolean;
};

/** [seq, moveX, moveZ, yaw, pitch, flags] — flags: 1=sprint, 2=throw. */
export type InputWire = [number, number, number, number, number, number];

export type AnimalState = {
  id: number; kind: AnimalKind;
  x: number; z: number; yaw: number;
  speed01: number; // 0 idle .. 1 full charge, drives anim blending
  hp: number;
};

/** [id, kindIndex, x, z, yaw, speed01, hp] */
export type AnimalWire = [number, number, number, number, number, number, number];

export type GameEvent =
  | { type: 'hit'; animalId: number; byPlayer: string; damage: number }
  | { type: 'kill'; animalId: number; byPlayer: string }
  | { type: 'meat'; byPlayer: string; amount: number }
  | { type: 'trample'; memberIndex: number; x: number; z: number }
  | { type: 'alert'; memberIndex: number; x: number; z: number }
  // ---- fauna (deer/wolf) events; animalId is the fauna GLOBAL id (deer 0-8, wolf 100-103) ----
  | { type: 'bite'; targetId: string; dmg: number; x: number; z: number }
  | { type: 'faunakill'; animalId: number; kind: AnimalKind; byPlayer: string; x: number; z: number }
  | { type: 'deerkill'; x: number; z: number };

/** Guest → host spear-hit claim (cold path, readable on purpose).
 *  dirX/dirZ = attack travel direction (attacker → animal), drives flee vector. */
export type HitMsg = {
  animalId: number;
  zone: 'head' | 'body';
  kind: AnimalKind;
  dirX: number;
  dirZ: number;
  /** Weapon-aware damage claimed by the guest; host clamps to a sane cap. */
  dmg?: number;
};

/** Host → clients, 15Hz. `t` is the host's sim clock in seconds. */
export type Snapshot = {
  t: number;
  players: PlayerWire[];
  animals: AnimalWire[];
  events: GameEvent[];
};

// ---- lobby ----

export type LobbyMember = PlayerProfile & { ready: boolean };

export type LobbyMsg =
  | { kind: 'hello'; member: LobbyMember }
  | { kind: 'update'; member: LobbyMember }
  | { kind: 'start'; seed: number }
  // Interim 10Hz peer-state broadcast until P3 host-authoritative snapshots take over.
  | { kind: 'pstate'; t: number; w: PlayerWire };

export type LobbyState = { members: LobbyMember[]; hostId: string; started: boolean };

/** World-position marker ping ("hunt here"). */
export type PingMsg = { x: number; z: number };

export type TeamPreview = { coop: boolean; sapiens: LobbyMember[]; neanderthal: LobbyMember[] };

/** Same species = one co-op tribe; mixed = two rival tribes split by species. */
export const previewTeams = (members: LobbyMember[]): TeamPreview => {
  const sapiens = members.filter((m) => m.species === 'sapiens');
  const neanderthal = members.filter((m) => m.species === 'neanderthal');
  return { coop: sapiens.length === 0 || neanderthal.length === 0, sapiens, neanderthal };
};

// ---- encode / decode ----

const r2 = (v: number): number => Math.round(v * 100) / 100;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export const encodePlayer = (s: PlayerState): PlayerWire => [
  s.id, r2(s.x), r2(s.y), r2(s.z), r3(s.yaw), r3(s.pitch), Math.max(0, ANIMS.indexOf(s.anim)),
];

export const decodePlayer = (
  w: PlayerWire,
  profiles: ReadonlyMap<string, PlayerProfile>,
): PlayerState => {
  const p = profiles.get(w[0]);
  return {
    id: w[0], x: w[1], y: w[2], z: w[3], yaw: w[4], pitch: w[5],
    anim: ANIMS[w[6]] ?? 'idle',
    species: p?.species ?? 'sapiens',
    name: p?.name ?? 'Hunter',
  };
};

export const encodeInput = (c: InputCmd): InputWire => [
  c.seq, r3(c.moveX), r3(c.moveZ), r3(c.yaw), r3(c.pitch),
  (c.sprint ? 1 : 0) | (c.throwing ? 2 : 0),
];

export const decodeInput = (w: InputWire): InputCmd => ({
  seq: w[0], moveX: w[1], moveZ: w[2], yaw: w[3], pitch: w[4],
  sprint: (w[5] & 1) !== 0,
  throwing: (w[5] & 2) !== 0,
});

export const encodeAnimal = (a: AnimalState): AnimalWire => [
  a.id, Math.max(0, ANIMAL_KINDS.indexOf(a.kind)),
  r2(a.x), r2(a.z), r3(a.yaw), r2(a.speed01), Math.round(a.hp),
];

export const decodeAnimal = (w: AnimalWire): AnimalState => ({
  id: w[0], kind: ANIMAL_KINDS[w[1]] ?? 'mammoth',
  x: w[2], z: w[3], yaw: w[4], speed01: w[5], hp: w[6],
});
