// Species feel profiles (EVOLUTION-MODE.md "Species FEEL canon") — maps a
// species-ladder rung onto the camera/locomotion profile PlayerControls eases
// toward. Pure data mapping: no three.js, no DOM.

import { rungData, rungOfSpecies, type Rung, type SpeciesId } from '../game/species-ladder';

export type BobStyle = 'lope' | 'transitional' | 'upright';

export interface SpeciesProfile {
  eyeHeightMul: number; // scales EYE_STAND/EYE_CROUCH (1.7m × heightScale)
  speedMul: number; // scales WALK/SPRINT/CROUCH caps
  jumpMul: number; // scales JUMP velocity
  bobStyle: BobStyle; // lope = fast bob + lateral sway, upright = current feel
  stoopRad: number; // 0..0.12 forward camera tilt (knuckle-walker hunch)
  fovBias: number; // deg added to base FOV (low to the ground = faster-feeling)
}

/** Identity profile — exactly the pre-evolution-mode behavior. */
export const DEFAULT_PROFILE: SpeciesProfile = {
  eyeHeightMul: 1, speedMul: 1, jumpMul: 1, bobStyle: 'upright', stoopRad: 0, fovBias: 0,
};

/** Numeric form PlayerControls lerps between (bobStyle → lope 0..1). */
export interface ProfileNums {
  eye: number; speed: number; jump: number; lope: number; stoop: number; fov: number;
}

export const profileNums = (p: SpeciesProfile): ProfileNums => ({
  eye: p.eyeHeightMul, speed: p.speedMul, jump: p.jumpMul,
  lope: p.bobStyle === 'lope' ? 1 : p.bobStyle === 'transitional' ? 0.5 : 0,
  stoop: p.stoopRad, fov: p.fovBias,
});

/** Eased (smoothstep) in-place mix of from→to at t∈[0,1] into out —
 *  PlayerControls calls this each frame during the 0.8s evolve growth. */
export function blendNums(from: ProfileNums, to: ProfileNums, t: number, out: ProfileNums): void {
  const k = t * t * (3 - 2 * t);
  for (const key of Object.keys(out) as (keyof ProfileNums)[]) {
    out[key] = from[key] + (to[key] - from[key]) * k;
  }
}

// ---- tunables ---------------------------------------------------------------
const STOOP_MAX_RAD = 0.12; // camera tilt at ladder stoop = 1 (Sahelanthropus)
const FOV_BIAS_MAX = 4; // deg at full stoop ("early rungs +4" — canon)
const LOPE_STOOP = 0.6; // ladder stoop ≥ this → full lope bob (rungs 1-3)
const TRANSITIONAL_STOOP = 0.2; // ≥ this → transitional (rungs 4-5)

/** Ladder rung → feel profile. Eye height ends up 1.7 × heightScale. */
export function buildProfileFromRung(rung: Rung): SpeciesProfile {
  const d = rungData(rung);
  return {
    eyeHeightMul: d.heightScale,
    speedMul: d.speedScale,
    jumpMul: Math.sqrt(d.heightScale), // shorter legs, proportionally shorter hop
    bobStyle: d.stoop >= LOPE_STOOP ? 'lope'
      : d.stoop >= TRANSITIONAL_STOOP ? 'transitional' : 'upright',
    stoopRad: d.stoop * STOOP_MAX_RAD,
    fovBias: Math.round(d.stoop * FOV_BIAS_MAX),
  };
}

// ---- THE HUNT per-species profile + perks ----------------------------------
//
// Hunt mode lets the player keep ONE species the whole round (no rung climbing),
// so the Evolution spread would feel punishing — afarensis at 0.62 eye / 1.18
// speed plays great for 90s of gun-game but cripples a 12-min hunt. We COMPRESS
// the stature/speed deltas toward the sapiens baseline (HUNT_FEEL_COMPRESS), so
// every species reads distinct in first-person without anyone feeling broken,
// then layer ONE role-defining perk per species (HUNT_PERKS) on top.

/** Fraction of Evolution's stature/speed/stoop spread kept in hunt mode. */
const HUNT_FEEL_COMPRESS = 0.6;

/** Lerp a per-rung multiplier toward 1 (sapiens baseline) by (1 - compress). */
const compress = (mul: number): number => 1 + (mul - 1) * HUNT_FEEL_COMPRESS;

/**
 * Hunt feel profile for a species: the Evolution rung profile with stature /
 * speed / stoop / fov compressed toward baseline so nobody is crippled across a
 * full 12-minute round. afarensis still reads short + quick + loping; neanderthal
 * still reads heavy and grounded — just at 60% of the gun-game spread.
 */
export function buildHuntProfile(species: SpeciesId): SpeciesProfile {
  const base = buildProfileFromRung(rungOfSpecies(species));
  return {
    eyeHeightMul: compress(base.eyeHeightMul),
    speedMul: compress(base.speedMul),
    jumpMul: compress(base.jumpMul),
    bobStyle: base.bobStyle, // keep the lope/upright read — it's the cheapest "feel apart"
    stoopRad: base.stoopRad * HUNT_FEEL_COMPRESS,
    fovBias: Math.round(base.fovBias * HUNT_FEEL_COMPRESS),
  };
}

/**
 * ONE role-defining perk per species for THE HUNT. All multipliers are relative
 * to sapiens baseline (1.0). main.ts applies these at boot — see
 * INTEGRATION-species5.md "FEEL wiring":
 *   detectionMul       → animal-state.ts stealth01 = 1 - detectionMul (smaller radius)
 *   staminaRegenMul    → PlayerControls.setStaminaRegenMul (and/or sprint-drain scale)
 *   throwDamageMul     → scale the DAMAGE/NEW_DAMAGE applied in onHit/onHitAny
 *   maxHpMul           → starting + respawn hp (BASE 100 × this)
 *   knockbackResist    → scale incoming bite/charge knockback (0 = none, 1 = immune)
 *   throwSpeedMul      → WeaponSystem.configure({ throwSpeedMul }) (flatter arc, faster)
 *   accuracyErrorRad   → WeaponSystem.configure({ accuracyErrorRad }) (0 = perfect)
 */
export interface HuntPerk {
  detectionMul: number; // ×animal alert radius (afarensis stealth)
  staminaRegenMul: number; // ×stamina regen / endurance (erectus persistence)
  throwDamageMul: number; // ×projectile damage (heidelbergensis power)
  maxHpMul: number; // ×base 100 hp (neanderthal toughness)
  knockbackResist: number; // 0..1 incoming-knockback reduction (neanderthal)
  throwSpeedMul: number; // ×launch speed (sapiens precision)
  accuracyErrorRad: number; // throw error cone half-angle (sapiens = 0)
  /** One-line lobby/HUD perk caption. */
  label: string;
}

const NEUTRAL: HuntPerk = {
  detectionMul: 1, staminaRegenMul: 1, throwDamageMul: 1, maxHpMul: 1,
  knockbackResist: 0, throwSpeedMul: 1, accuracyErrorRad: 0.02, label: '',
};

export const HUNT_PERKS: Record<SpeciesId, HuntPerk> = {
  // Smallest, quietest: animals notice you 20% later → stalk in close.
  afarensis: { ...NEUTRAL, detectionMul: 0.8, throwSpeedMul: 0.92, accuracyErrorRad: 0.05,
    label: 'STALKER — animals spot you 20% later' },
  // The persistence hunter: stamina drains 25% slower → run the herd down.
  erectus: { ...NEUTRAL, staminaRegenMul: 1.35, label: 'PERSISTENCE — 25% less stamina drain' },
  // Broad shoulders, heavy spear: +20% thrown damage.
  heidelbergensis: { ...NEUTRAL, throwDamageMul: 1.2, label: 'POWER THROW — +20% spear damage' },
  // Barrel-chested, built for the ice: +25% hp and shrugs off knockback.
  neanderthal: { ...NEUTRAL, maxHpMul: 1.25, knockbackResist: 0.5,
    label: 'IRONHIDE — +25% HP, resists knockback' },
  // Lean and precise: faster, flatter, perfectly accurate throws.
  sapiens: { ...NEUTRAL, throwSpeedMul: 1.15, accuracyErrorRad: 0,
    label: 'MARKSMAN — +15% throw speed, perfect aim' },
};

export const huntPerk = (species: SpeciesId): HuntPerk => HUNT_PERKS[species];
