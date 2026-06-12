// Species feel profiles (EVOLUTION-MODE.md "Species FEEL canon") — maps a
// species-ladder rung onto the camera/locomotion profile PlayerControls eases
// toward. Pure data mapping: no three.js, no DOM.

import { rungData, type Rung } from '../game/species-ladder';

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
