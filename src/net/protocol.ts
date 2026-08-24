// Wire protocol for Primal Hunt P2P sessions.
// Hot-path messages (inputs ~30Hz, snapshots 15Hz) use compact tuples;
// lobby traffic uses readable objects. All payloads are Trystero-JSON-safe.
import type { WorldId } from '../world/worlds';

// The five playable hominins (THE HUNT) — ids mirror src/game/species-ladder.ts
// SpeciesId / rung order (afarensis=1 … sapiens=5). 'sapiens'/'neanderthal' keep
// their pre-5-species wire values so old peers stay readable.
// WIRE COMPAT: PlayerProfile.species rides lobby hello messages as a plain string.
// Builds older than the 5-species widening only know 'sapiens'|'neanderthal', so
// they decode the three new ids (afarensis/erectus/heidelbergensis) as the
// 'sapiens' fallback (see decodePlayer) — new species degrade to sapiens visuals
// on stale clients. Acceptable pre-launch; no version gate needed.
export type Species =
  | 'afarensis' | 'erectus' | 'heidelbergensis' | 'neanderthal' | 'sapiens';
export type Anim = 'idle' | 'walk' | 'run' | 'throw';
export type AnimalKind = 'mammoth' | 'deer' | 'wolf' | 'hare' | 'bison' | 'reindeer';

export const ANIMS: readonly Anim[] = ['idle', 'walk', 'run', 'throw'];
export const ANIMAL_KINDS: readonly AnimalKind[] = ['mammoth', 'deer', 'wolf', 'hare', 'bison', 'reindeer'];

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
  /** Optional at the type level (older callers); decodePlayer always fills it (100 default). */
  hp?: number;
};

/** [id, x, y, z, yaw, pitch, animIndex, hp] — species/name are lobby-static.
 *  hp appended 2026-06-11 (net-gaps): wolf-pack courage + PvP read real remote hp.
 *  Typed as a required 8-tuple (Trystero's JSON payload constraint forbids
 *  optional/undefined slots) but decodePlayer runtime-tolerates 7-element wires
 *  from older peers — hp defaults to 100. */
export type PlayerWire = [string, number, number, number, number, number, number, number];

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
  /** Host-granted harvest: tribe score + butcher-count mirror; byPlayer===selfId → +personal meat.
   *  carcass = session butcher key (mammoth member index | FAUNA_ID_OFFSET + fauna global id). */
  | { type: 'meat'; byPlayer: string; tribe: Species; amount: number; carcass: number; count: number }
  | { type: 'feed'; byPlayer: string }
  /** Host-authoritative tribe hunger, 1Hz + immediately after every feed. */
  | { type: 'hunger'; v: number }
  | { type: 'trample'; memberIndex: number; x: number; z: number }
  | { type: 'alert'; memberIndex: number; x: number; z: number }
  // ---- fauna events; animalId is the fauna GLOBAL id (deer/hare/bison/reindeer 0..n, wolf 100-103) ----
  | { type: 'bite'; targetId: string; dmg: number; x: number; z: number }
  | { type: 'faunakill'; animalId: number; kind: AnimalKind; byPlayer: string; x: number; z: number }
  | { type: 'deerkill'; x: number; z: number }
  | { type: 'stampede'; x: number; z: number; n: number }
  | { type: 'migration'; x: number; z: number; n: number }
  | { type: 'wolfRouted'; x: number; z: number; n: number }
  /** A wolf pack tore a chunk off an undefended carcass — decrements its butcher
   *  yield. carcass = session butcher key (mammoth member idx | FAUNA_ID_OFFSET + id). */
  | { type: 'meatSteal'; carcass: number; x: number; z: number }
  // ---- evolution mode (host mirrors EvolutionMode events; guests do NOT run EvolutionMode) ----
  | { type: 'evolve'; id: string; rung: number }
  | { type: 'devolve'; id: string; rung: number }
  | { type: 'evowin'; id: string }
  | { type: 'pvpkill'; killerId: string; victimId: string; melee: boolean }
  /** Host-resolved PvP damage; the target mirrors `hp` as authoritative. */
  | { type: 'phit'; targetId: string; byPlayer: string; dmg: number; hp: number };

/** Guest → host hit claim (cold path, readable on purpose). Exactly ONE of
 *  animalId | targetPlayerId is set — animal hit vs PvP hit. Both optional keeps
 *  the wire backward-compatible with animal-only peers.
 *  dirX/dirZ = attack travel direction (attacker → target), drives flee/knockback. */
export type HitMsg = {
  /** Animal claim: mammoth member index, or fauna GLOBAL id (un-offset). */
  animalId?: number;
  /** PvP claim: peer id or 'bot-N'. Host validates + clamps via pvpDamage(). */
  targetPlayerId?: string;
  zone: 'head' | 'body';
  /** Required with animalId; absent for PvP claims. */
  kind?: AnimalKind;
  dirX: number;
  dirZ: number;
  /** Weapon-aware damage claimed by the guest; host clamps to a sane cap. */
  dmg?: number;
  /** Non-damage animal effect claim; currently bolas entangle. */
  effect?: 'bolas';
};

/** Guest → host gameplay request ('act' channel). Host applies to its
 *  authoritative session and answers via 'feed'/'hunger'/'meat' GameEvents.
 *  carcass = session butcher key; tribe = sender's tribe (loose validation,
 *  same trust model as HitMsg.dmg — host clamps yields itself). */
export type ActMsg =
  | { act: 'feed' }
  | { act: 'butcher'; carcass: number; tribe: Species }
  | { act: 'noise'; x: number; z: number };

/** Host → clients, 15Hz. `t` is the host's sim clock in seconds. */
export type Snapshot = {
  t: number;
  players: PlayerWire[];
  animals: AnimalWire[];
  events: GameEvent[];
};

// ---- lobby ----

export type GameMode = 'hunt' | 'evolution' | 'daily';

export type LobbyMember = PlayerProfile & { ready: boolean };

/** [id, name, rung, kills, alive, rungKills] — evolution ladder row, cold path (1Hz).
 *  Decode still treats missing rungKills as zero for older peers. */
export type StandingsWire = [
  id: string, name: string, rung: number, kills: number, alive: 0 | 1, rungKills: number,
];

export type LobbyMsg =
  | { kind: 'hello'; member: LobbyMember }
  | { kind: 'update'; member: LobbyMember }
  // mode is the host's authoritative pick; `mode ?? 'hunt'` keeps old peers compatible.
  | { kind: 'start'; seed: number; mode?: GameMode; world?: WorldId }
  // Interim 10Hz peer-state broadcast until P3 host-authoritative snapshots take over.
  | { kind: 'pstate'; t: number; w: PlayerWire }
  // Evolution full-ladder resync, host → all at 1Hz. Late joiners + droppy peers
  // rebuild the whole scoreboard (incl. bot names) from any single message.
  | { kind: 'standings'; t: number; s: StandingsWire[] };

export type LobbyState = { members: LobbyMember[]; hostId: string; started: boolean };

/** World-position marker ping ("hunt here"). */
export type PingMsg = { x: number; z: number };

/** N-way tribe split: one entry per distinct species present, each with its
 *  members. `coop` is true when everyone shares one species (a single tribe). */
export type TeamPreview = {
  coop: boolean;
  /** Species present in roster order of first appearance → its members. */
  tribes: { species: Species; members: LobbyMember[] }[];
};

/** Same species = one co-op tribe; mixed = N rival tribes, one per distinct
 *  species. Generalized from the old sapiens-vs-neanderthal split so all five
 *  hominins can field a tribe. Tribe order follows first appearance in roster. */
export const previewTeams = (members: LobbyMember[]): TeamPreview => {
  const order: Species[] = [];
  const bySpecies = new Map<Species, LobbyMember[]>();
  for (const m of members) {
    let list = bySpecies.get(m.species);
    if (!list) { list = []; bySpecies.set(m.species, list); order.push(m.species); }
    list.push(m);
  }
  const tribes = order.map((species) => ({ species, members: bySpecies.get(species)! }));
  return { coop: tribes.length <= 1, tribes };
};

// ---- encode / decode ----

const r2 = (v: number): number => Math.round(v * 100) / 100;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export const encodePlayer = (s: PlayerState): PlayerWire => [
  s.id, r2(s.x), r2(s.y), r2(s.z), r3(s.yaw), r3(s.pitch), Math.max(0, ANIMS.indexOf(s.anim)),
  Math.round(s.hp ?? 100),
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
    hp: w[7] ?? 100, // 7-element wires from older peers decode as healthy
  };
};

/** StandingsWire → EvoHUD Standing shape. `rung` is a plain number on the wire;
 *  the caller casts to Rung (host only ever sends clamped 1-11 values). */
export const decodeStanding = (s: StandingsWire): {
  id: string; name: string; isBot: boolean;
  rung: number; kills: number; deaths: number; alive: boolean; rungKills?: number;
} => ({
  id: s[0], name: s[1], isBot: s[0].startsWith('bot-'),
  rung: s[2], kills: s[3], deaths: 0, alive: s[4] === 1, rungKills: s[5] ?? 0,
});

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
