// Evolution-mode species ladder — single source of truth for the 11 hominin
// rungs (EVOLUTION-MODE.md canon, locked 2026-06-11). Pure data: no three.js,
// no DOM. Consumed by EvolutionMode (rules), species-morph (visuals), the
// weapons agent (weapon swaps) and EvoHUD (ladder scoreboard).

/** Weapon ids across the full ladder. Superset of protocol WeaponKind —
 *  the weapons agent maps these onto real systems (see INTEGRATION-evolution.md). */
export type EvoWeaponKind =
  | 'rock' | 'sharpstone' | 'club' | 'sling' | 'throwstick'
  | 'woodspear' | 'stonespear' | 'heavyspear' | 'atlatl' | 'bow';

export type Rung = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

/** Melee profile: 'only' = pure melee (club), 'jab' = melee jab + throw
 *  (spears). Melee KILLS demote the victim one rung — EVOLUTION-MODE.md rules. */
export type MeleeProfile = 'none' | 'only' | 'jab';

export type SpeciesRung = {
  rung: Rung;
  species: string; // display name
  blurb: string; // one-liner under the name on the ladder UI
  weapon: EvoWeaponKind;
  melee: MeleeProfile;
  heightScale: number; // bone-scale multiplier vs base avatar
  speedScale: number; // move-speed multiplier
  hpMod: number; // added to BASE_HP
  armorHits: number; // hide armor — absorbs N hits per life (Denisovan)
  furCoverage: number; // 0..1 fur-shell density
  stoop: number; // 0 upright .. 1 deep knuckle stoop
  hitboxScale: number; // PvP hit-sphere multiplier
  flavor: string; // center-banner line on evolving INTO this rung
};

export const BASE_HP = 100;
export const RUNG_COUNT = 11;

export const SPECIES_LADDER: readonly SpeciesRung[] = [
  {
    rung: 1, species: 'Sahelanthropus', blurb: 'The first to look up.',
    weapon: 'rock', melee: 'none',
    heightScale: 0.72, speedScale: 1.15, hpMod: 0, armorHits: 0,
    furCoverage: 1.0, stoop: 1.0, hitboxScale: 0.72,
    flavor: 'It begins in the tall grass. Knuckles brush the earth one last time.',
  },
  {
    rung: 2, species: 'Australopithecus afarensis', blurb: "Lucy's kin, edge in hand.",
    weapon: 'sharpstone', melee: 'none',
    heightScale: 0.78, speedScale: 1.12, hpMod: 0, armorHits: 0,
    furCoverage: 0.85, stoop: 0.8, hitboxScale: 0.78,
    flavor: 'Your grip tightens. The stone has an edge now — and so do you.',
  },
  {
    rung: 3, species: 'Homo habilis', blurb: 'The handy one.',
    weapon: 'club', melee: 'only',
    heightScale: 0.82, speedScale: 1.08, hpMod: 0, armorHits: 0,
    furCoverage: 0.75, stoop: 0.6, hitboxScale: 0.82,
    flavor: 'Wood becomes weapon, weight becomes will. Get close.',
  },
  {
    rung: 4, species: 'Homo erectus', blurb: 'First to stand tall, first to wander.',
    weapon: 'sling', melee: 'none',
    heightScale: 0.95, speedScale: 1.05, hpMod: 0, armorHits: 0,
    furCoverage: 0.45, stoop: 0.3, hitboxScale: 0.95,
    flavor: 'Your spine straightens. The horizon widens.',
  },
  {
    rung: 5, species: 'Homo antecessor', blurb: 'Pioneer of the far shore.',
    weapon: 'throwstick', melee: 'none',
    heightScale: 0.96, speedScale: 1.02, hpMod: 0, armorHits: 0,
    furCoverage: 0.35, stoop: 0.2, hitboxScale: 0.96,
    flavor: 'New lands, new hungers. The stick flies farther than fear.',
  },
  {
    rung: 6, species: 'Homo heidelbergensis', blurb: 'Big-browed spear master.',
    weapon: 'woodspear', melee: 'jab',
    heightScale: 1.0, speedScale: 1.0, hpMod: 0, armorHits: 0,
    furCoverage: 0.25, stoop: 0.1, hitboxScale: 1.0,
    flavor: 'Shoulders square beneath a heavy spear. You hunt — you are not hunted.',
  },
  {
    rung: 7, species: 'Homo neanderthalensis', blurb: 'Built for the ice.',
    weapon: 'stonespear', melee: 'jab',
    heightScale: 1.0, speedScale: 0.95, hpMod: 20, armorHits: 0,
    furCoverage: 0.2, stoop: 0.1, hitboxScale: 1.0,
    flavor: 'Cold carves you thick and hard. The glacier knows your name.',
  },
  {
    rung: 8, species: 'Denisovan', blurb: 'Ghost of the mountains.',
    weapon: 'heavyspear', melee: 'jab',
    heightScale: 1.0, speedScale: 0.95, hpMod: 0, armorHits: 1,
    furCoverage: 0.15, stoop: 0.05, hitboxScale: 1.0,
    flavor: 'Mountain blood, hide and bone. You wear the herd you slew.',
  },
  {
    rung: 9, species: 'Homo floresiensis', blurb: 'Small, swift, deadly.',
    weapon: 'atlatl', melee: 'none',
    heightScale: 0.65, speedScale: 1.1, hpMod: -20, armorHits: 0,
    furCoverage: 0.1, stoop: 0.05, hitboxScale: 0.65,
    flavor: 'Small island, smaller body — sharpest aim on the steppe.',
  },
  {
    rung: 10, species: 'Homo sapiens', blurb: 'The storyteller with a bow.',
    weapon: 'bow', melee: 'none',
    heightScale: 1.0, speedScale: 1.0, hpMod: 0, armorHits: 0,
    furCoverage: 0.05, stoop: 0, hitboxScale: 1.0,
    flavor: 'The string sings. Distance dies.',
  },
  {
    rung: 11, species: 'Modern sapiens', blurb: 'Everything, armed with a rock.',
    weapon: 'rock', melee: 'jab', // bare-hands finisher counts as melee
    heightScale: 1.0, speedScale: 1.0, hpMod: 0, armorHits: 0,
    furCoverage: 0, stoop: 0, hitboxScale: 1.0,
    flavor: 'Full circle. One stone, thrown true, ends the whole story.',
  },
];

/** Clamp any number to a valid rung. */
export const clampRung = (n: number): Rung =>
  Math.min(RUNG_COUNT, Math.max(1, Math.round(n))) as Rung;

export const rungData = (rung: Rung): SpeciesRung => SPECIES_LADDER[rung - 1];

export const maxHpAt = (rung: Rung): number => BASE_HP + rungData(rung).hpMod;
