import { fnv1a32 } from '../core/rng';

export type WorldId =
  | 'ice-valley-v001'
  | 'pine-basin-v001'
  | 'wind-steppe-v001'
  | 'bonefield-v001';

export interface WorldPreset {
  id: WorldId;
  title: string;
  tag: string;
  blurb: string;
  terrainSeedOffset: number;
  terrain: {
    steppeScale: number;
    hillScale: number;
    mountainScale: number;
    snowLineOffset: number;
    lowlandSnow: number;
    grassTint: [number, number, number];
    rockTint: [number, number, number];
    snowTint: [number, number, number];
  };
  vegetation: {
    trees: number;
    rocks: number;
    tufts: number;
    grass: number;
  };
  weather: {
    snowAlpha: number;
    fallSpeed: number;
    fogScale: number;
    gustScale: number;
  };
}

export const DEFAULT_WORLD_ID: WorldId = 'ice-valley-v001';

export const WORLD_PRESETS: Record<WorldId, WorldPreset> = {
  'ice-valley-v001': {
    id: 'ice-valley-v001',
    title: 'ICE VALLEY',
    tag: 'FROZEN LAKE · AURORA',
    blurb: 'Classic glacier basin. Clear sightlines, hard snow, cracked ice.',
    terrainSeedOffset: 0,
    terrain: {
      steppeScale: 1,
      hillScale: 1,
      mountainScale: 1,
      snowLineOffset: 0,
      lowlandSnow: 1,
      grassTint: [1, 1, 1],
      rockTint: [1, 1, 1],
      snowTint: [1, 1, 1],
    },
    vegetation: { trees: 1, rocks: 1, tufts: 1, grass: 1 },
    weather: { snowAlpha: 1, fallSpeed: 1, fogScale: 1, gustScale: 1 },
  },
  'pine-basin-v001': {
    id: 'pine-basin-v001',
    title: 'PINE BASIN',
    tag: 'DENSE TREES · CLOSE STALKS',
    blurb: 'A darker forested bowl with more cover, rocks, and close-range ambushes.',
    terrainSeedOffset: 3109,
    terrain: {
      steppeScale: 0.92,
      hillScale: 0.86,
      mountainScale: 0.92,
      snowLineOffset: 8,
      lowlandSnow: 0.55,
      grassTint: [0.84, 1.02, 0.88],
      rockTint: [0.82, 0.90, 0.95],
      snowTint: [0.90, 0.96, 1.02],
    },
    vegetation: { trees: 1.38, rocks: 1.14, tufts: 1.08, grass: 1.16 },
    weather: { snowAlpha: 0.74, fallSpeed: 0.84, fogScale: 1.18, gustScale: 0.78 },
  },
  'wind-steppe-v001': {
    id: 'wind-steppe-v001',
    title: 'WIND STEPPE',
    tag: 'OPEN GROUND · WHITEOUTS',
    blurb: 'Wide exposed ridges, fewer trees, more snow gusts, longer throwing lanes.',
    terrainSeedOffset: 8117,
    terrain: {
      steppeScale: 1.12,
      hillScale: 1.18,
      mountainScale: 1.08,
      snowLineOffset: -7,
      lowlandSnow: 1.28,
      grassTint: [1.06, 0.98, 0.88],
      rockTint: [1.04, 1.00, 0.92],
      snowTint: [1.02, 1.03, 1.05],
    },
    vegetation: { trees: 0.58, rocks: 1.26, tufts: 0.82, grass: 0.72 },
    weather: { snowAlpha: 1.28, fallSpeed: 1.18, fogScale: 0.92, gustScale: 1.42 },
  },
  'bonefield-v001': {
    id: 'bonefield-v001',
    title: 'BONEFIELD',
    tag: 'RAVENS · OLD KILLS',
    blurb: 'A bleak gravel shelf with sparse cover, darker rock, and scavenger drama.',
    terrainSeedOffset: 12941,
    terrain: {
      steppeScale: 1.05,
      hillScale: 1.34,
      mountainScale: 0.86,
      snowLineOffset: 15,
      lowlandSnow: 0.34,
      grassTint: [0.78, 0.86, 0.78],
      rockTint: [1.08, 0.98, 0.86],
      snowTint: [0.92, 0.94, 0.96],
    },
    vegetation: { trees: 0.42, rocks: 1.48, tufts: 0.62, grass: 0.58 },
    weather: { snowAlpha: 0.58, fallSpeed: 0.78, fogScale: 1.28, gustScale: 0.92 },
  },
};

export const WORLD_IDS = Object.keys(WORLD_PRESETS) as WorldId[];

export function isWorldId(value: unknown): value is WorldId {
  return typeof value === 'string' && value in WORLD_PRESETS;
}

export function sanitizeWorldId(value: unknown, fallback: WorldId = DEFAULT_WORLD_ID): WorldId {
  return isWorldId(value) ? value : fallback;
}

export function worldPreset(value: unknown): WorldPreset {
  return WORLD_PRESETS[sanitizeWorldId(value)];
}

export function worldForDailySeed(seed: number): WorldId {
  const ids = WORLD_IDS;
  return ids[Math.abs(seed >>> 0) % ids.length] ?? DEFAULT_WORLD_ID;
}

export function worldForDate(date: string): WorldId {
  return worldForDailySeed(fnv1a32(`primal-hunt-world-${date}`));
}
