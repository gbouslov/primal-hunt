import { FAUNA_STEALTH_DIST_BOOST, stealthHardPanicRadius, type Critter } from '../src/entities/quadruped';
import { HUNT_PERKS } from '../src/player/species-profile';
import { DEFS } from '../src/player/weapon-meshes';

const fail = (msg: string): never => {
  throw new Error(msg);
};

const assert = (ok: boolean, msg: string): void => {
  if (!ok) fail(msg);
};

const crouchCreepStealth = 0.9;
const perceivedMul = 1 + FAUNA_STEALTH_DIST_BOOST * crouchCreepStealth;

const rawTrip = (perceivedRadius: number): number => perceivedRadius / perceivedMul;
const softTrip = (perceivedRadius: number): number => (
  stealthHardPanicRadius({ tstealth: crouchCreepStealth } as Critter, perceivedRadius) / perceivedMul
);

assert(rawTrip(40) <= 14, `deer flee raw range too punishing: ${rawTrip(40).toFixed(1)}m`);
assert(rawTrip(58) <= 20, `hare flush raw range too punishing: ${rawTrip(58).toFixed(1)}m`);
assert(rawTrip(36) <= 13, `bison bolt raw range too punishing: ${rawTrip(36).toFixed(1)}m`);
assert(softTrip(40) <= 8.2, `crouched deer instant-panic range too punishing: ${softTrip(40).toFixed(1)}m`);
assert(softTrip(58) <= 11.8, `crouched hare instant-flush range too punishing: ${softTrip(58).toFixed(1)}m`);
assert(softTrip(36) <= 7.4, `crouched bison instant-bolt range too punishing: ${softTrip(36).toFixed(1)}m`);

assert(DEFS.spear.speed >= 34, 'hunt spear should reach across short openings');
assert(DEFS.atlatl.speed >= 48 && (DEFS.atlatl.gravity ?? 16) <= 12, 'atlatl should fly fast and flat');
assert(DEFS.sling.speed >= 42 && DEFS.sling.cooldownS <= 1.35 && (DEFS.sling.gravity ?? 16) <= 10, 'sling should be accessible at medium range');
assert(DEFS.throwingStick.speed >= 34 && (DEFS.throwingStick.gravity ?? 16) <= 11, 'kylie should reach visibly farther');
assert(DEFS.bolas.speed >= 28 && DEFS.bolas.cooldownS <= 0.8, 'bolas should feel usable before animals bolt');
assert(DEFS.woodenSpear.speed >= 34, 'wooden spear should not feel weaker than the hunt spear');
assert(DEFS.heavySpear.speed >= 29 && DEFS.heavySpear.windupS <= 0.5, 'heavy spear should be powerful without feeling stuck');
assert(DEFS.bow.draw?.maxSpeed === 64 && DEFS.bow.draw.maxS <= 0.85 && (DEFS.bow.gravity ?? 16) <= 6.5, 'bow should reach farther with less arc');
assert(HUNT_PERKS.afarensis.accuracyErrorRad <= 0.03, 'stalker throws should not feel randomly wrong');
assert(HUNT_PERKS.erectus.accuracyErrorRad <= 0.01, 'neutral hunt throws should stay player-readable');
assert(HUNT_PERKS.sapiens.accuracyErrorRad === 0, 'sapiens marksman identity should remain perfect aim');

console.log(`PASS accessibility tuning: crouch perceived x${perceivedMul.toFixed(2)}, instant panic softened, ranged arsenal flattened`);
