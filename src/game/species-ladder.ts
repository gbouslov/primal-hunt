// Evolution-mode species ladder — single source of truth for the FIVE hominin
// rungs (EVOLUTION-MODE.md canon, locked 2026-06-11; 5-species rewrite 2026-06-11).
// Pure data: no three.js, no DOM. Consumed by EvolutionMode (rules),
// species-morph (visuals), the weapons agent (weapon swaps), species-profile
// (camera/feel) and EvoHUD (ladder scoreboard).
//
// FIVE hyper-distinct species, two kills per rung (10-kill match), melee death
// demotes one rung, a kill on rung 5 wins:
//   1 Australopithecus afarensis — rock        (small, fast, full fur, deep stoop)
//   2 Homo erectus               — club/MELEE   (the first runner, sparse fur)
//   3 Homo heidelbergensis       — wooden spear (tall, broad, +15 hp)
//   4 Homo neanderthalensis      — heavy spear  (barrel-chested, +30 hp, no fur)
//   5 Homo sapiens               — bow          (lean, baseline, perfect aim)

/** Weapon ids across the ladder. Superset of protocol WeaponKind — the weapons
 *  agent maps these onto real systems (see INTEGRATION-evolution.md). The full
 *  union is preserved for wire/back-compat even though only five are used now. */
export type EvoWeaponKind =
  | 'rock' | 'sharpstone' | 'club' | 'sling' | 'throwstick'
  | 'woodspear' | 'stonespear' | 'heavyspear' | 'atlatl' | 'bow';

export type Rung = 1 | 2 | 3 | 4 | 5;

/** Stable wire/appearance id per rung (matches protocol `Species`). Display name
 *  lives in `SpeciesRung.species`; this is the JSON-safe key used everywhere a
 *  player picks a hominin (lobby cards, appearance, Record<Species,...> maps). */
export type SpeciesId = 'afarensis' | 'erectus' | 'heidelbergensis' | 'neanderthal' | 'sapiens';
export const SPECIES_IDS: readonly SpeciesId[] = [
  'afarensis', 'erectus', 'heidelbergensis', 'neanderthal', 'sapiens',
];
/** Rung (1..5) for a species id, and the inverse. Kept in lock-step with SPECIES_LADDER order. */
export const rungOfSpecies = (id: SpeciesId): Rung => (SPECIES_IDS.indexOf(id) + 1 || 5) as Rung;
export const speciesOfRung = (rung: Rung): SpeciesId => SPECIES_IDS[rung - 1];

/** Melee profile: 'only' = pure melee (club), 'jab' = melee jab + throw
 *  (spears). Melee KILLS demote the victim one rung — EVOLUTION-MODE.md rules. */
export type MeleeProfile = 'none' | 'only' | 'jab';

export type SpeciesRung = {
  rung: Rung;
  id: SpeciesId; // stable wire/appearance key (lobby cards, Record<Species,...> maps)
  species: string; // display name
  trait: string; // two-word lobby-card trait (e.g. "STEALTH · SWIFT")
  blurb: string; // one-liner under the name on the ladder UI / lobby
  weapon: EvoWeaponKind;
  melee: MeleeProfile;
  heightScale: number; // bone-scale multiplier vs base avatar (eye = 1.7 × this)
  speedScale: number; // move-speed multiplier
  hpMod: number; // added to BASE_HP
  armorHits: number; // hide armor — absorbs N hits per life (unused at 5 rungs)
  furCoverage: number; // 0..1 fur-shell density
  stoop: number; // 0 upright .. 1 deep knuckle stoop
  hitboxScale: number; // PvP hit-sphere multiplier (tracks heightScale)
  flavor: string; // center-banner line on evolving INTO this rung
};

export const BASE_HP = 100;
export const RUNG_COUNT = 5;

/** Kills needed to climb one rung. Two kills advance → 10-kill match (5 rungs). */
export const KILLS_PER_RUNG = 2;

export const SPECIES_LADDER: readonly SpeciesRung[] = [
  {
    rung: 1, id: 'afarensis', species: 'Australopithecus afarensis',
    trait: 'STEALTH · SWIFT', blurb: "Lucy's kin — small, quick, alive against all odds.",
    weapon: 'rock', melee: 'none',
    heightScale: 0.62, speedScale: 1.18, hpMod: 0, armorHits: 0,
    furCoverage: 1.0, stoop: 1.0, hitboxScale: 0.82, // visual stays 0.62; PvP floor raised — 0.62 was nearly unhittable (user playtest)
    flavor: 'Small. Quick. Alive against all odds. The grass towers; a stone fits your hand.',
  },
  {
    rung: 2, id: 'erectus', species: 'Homo erectus',
    trait: 'ENDURANCE · RUNNER', blurb: 'The first runner — endless legs, a club in hand.',
    weapon: 'club', melee: 'only',
    heightScale: 0.97, speedScale: 1.08, hpMod: 0, armorHits: 0,
    furCoverage: 0.5, stoop: 0.15, hitboxScale: 0.97,
    flavor: 'Your spine straightens and your legs find the horizon. Run them down. Get close.',
  },
  {
    rung: 3, id: 'heidelbergensis', species: 'Homo heidelbergensis',
    trait: 'POWER · SPEAR', blurb: 'Broad-shouldered spear master, built to outlast.',
    weapon: 'woodspear', melee: 'jab',
    heightScale: 1.03, speedScale: 1.0, hpMod: 15, armorHits: 0,
    furCoverage: 0.35, stoop: 0, hitboxScale: 1.03,
    flavor: 'Shoulders square beneath a heavy spear. You hunt now — you are not hunted.',
  },
  {
    rung: 4, id: 'neanderthal', species: 'Homo neanderthalensis',
    trait: 'TOUGH · STOCKY', blurb: 'Barrel-chested, brow like granite, born for the ice.',
    weapon: 'heavyspear', melee: 'jab',
    heightScale: 0.976, speedScale: 0.92, hpMod: 30, armorHits: 0,
    furCoverage: 0, stoop: 0, hitboxScale: 0.976,
    flavor: 'Cold carves you thick and hard, hide-wrapped and unbreakable. The glacier knows your name.',
  },
  {
    rung: 5, id: 'sapiens', species: 'Homo sapiens',
    trait: 'PRECISE · DEADLY', blurb: 'Lean, clever, deadly at distance — the storyteller with a bow.',
    weapon: 'bow', melee: 'none',
    heightScale: 1.047, speedScale: 1.0, hpMod: 0, armorHits: 0,
    furCoverage: 0, stoop: 0, hitboxScale: 1.047,
    flavor: 'The string sings and distance dies. One true shot ends the whole long story.',
  },
];

/** Clamp any number to a valid rung. */
export const clampRung = (n: number): Rung =>
  Math.min(RUNG_COUNT, Math.max(1, Math.round(n))) as Rung;

export const rungData = (rung: Rung): SpeciesRung => SPECIES_LADDER[rung - 1];

export const maxHpAt = (rung: Rung): number => BASE_HP + rungData(rung).hpMod;
