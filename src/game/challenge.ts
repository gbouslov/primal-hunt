import { sanitizeWorldId, type WorldId } from '../world/worlds';

export type DailyChallengeTarget = {
  date: string;
  world: WorldId;
  targetMeat: number;
  mammoths: number;
  hares: number;
  bison: number;
  reindeer: number;
  deaths: number;
  bestThrowM: number;
  iceTraps: number;
  bolasSnared: number;
  kylieArcs: number;
  stampedes: number;
  migrations: number;
  wolfSteals: number;
  wolfRouts: number;
  tribeDowns: number;
  style: string;
};

export type DailyChallengeResult = {
  target: DailyChallengeTarget;
  finalMeat: number;
  delta: number;
  state: 'beat' | 'missed';
};

export type EvolutionChallengeTarget = {
  winner: string;
  kills: number;
  deaths: number;
  rung: number;
  me: string;
  myKills: number;
  myRung: number;
  players: number;
  top: string;
  topKills: number;
  rival: string;
  rivalRung: number;
  rivalKills: number;
  beat: string;
  date: string;
  ghostName: string;
  world: WorldId;
};

const readInt = (params: URLSearchParams, key: string, fallback = 0): number => {
  const raw = params.get(key);
  if (raw === null) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
};

const readDate = (params: URLSearchParams): string => {
  const raw = params.get('date') ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '';
};

const mergedChallengeParams = (search: string): URLSearchParams => {
  const root = new URLSearchParams(search);
  const raw = root.get('challenge');
  const out = raw && raw !== '1' ? new URLSearchParams(raw) : new URLSearchParams();
  root.forEach((value, key) => {
    if (key !== 'challenge' && !out.has(key)) out.set(key, value);
  });
  return out;
};

const readName = (params: URLSearchParams, key: string, fallback = ''): string =>
  (params.get(key) ?? fallback).replace(/[^\w '.-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);

export const parseDailyChallenge = (search: string): DailyChallengeTarget | null => {
  const root = new URLSearchParams(search);
  if (!root.has('challenge')) return null;
  const params = mergedChallengeParams(search);
  const targetMeat = readInt(params, 'target', readInt(params, 'meat', -1));
  if (targetMeat < 0) return null;
  return {
    date: readDate(params),
    world: sanitizeWorldId(params.get('world')),
    targetMeat,
    mammoths: readInt(params, 'mammoths'),
    hares: readInt(params, 'hares'),
    bison: readInt(params, 'bison'),
    reindeer: readInt(params, 'reindeer'),
    deaths: readInt(params, 'deaths'),
    bestThrowM: readInt(params, 'best'),
    iceTraps: readInt(params, 'ice'),
    bolasSnared: readInt(params, 'bolas'),
    kylieArcs: readInt(params, 'kylie'),
    stampedes: readInt(params, 'stampedes'),
    migrations: readInt(params, 'migrations'),
    wolfSteals: readInt(params, 'wolves'),
    wolfRouts: readInt(params, 'routs'),
    tribeDowns: readInt(params, 'tribe'),
    style: (params.get('style') ?? '').slice(0, 32),
  };
};

export const parseEvolutionChallenge = (search: string): EvolutionChallengeTarget | null => {
  const root = new URLSearchParams(search);
  if (!root.has('challenge')) return null;
  const params = mergedChallengeParams(search);
  const winner = readName(params, 'winner', readName(params, 'top', 'Unknown'));
  const rival = readName(params, 'rival');
  const top = readName(params, 'top', winner);
  const base = winner || top || rival;
  if (!base) return null;
  const upperBase = base.toUpperCase();
  const ghostBase = upperBase.endsWith('S') ? `${upperBase}' GHOST` : `${upperBase}'S GHOST`;
  const rawBeat = (params.get('beat') ?? '').replace(/[^\w-]/g, '').slice(0, 24);
  return {
    winner: winner || base,
    kills: readInt(params, 'kills'),
    deaths: readInt(params, 'deaths'),
    rung: readInt(params, 'rung', 1),
    me: readName(params, 'me'),
    myKills: readInt(params, 'myKills'),
    myRung: readInt(params, 'myRung', 1),
    players: readInt(params, 'players', 12),
    top,
    topKills: readInt(params, 'topKills'),
    rival,
    rivalRung: readInt(params, 'rivalRung'),
    rivalKills: readInt(params, 'rivalKills'),
    beat: rawBeat === '1' ? 'duel' : rawBeat,
    date: readDate(params),
    ghostName: ghostBase.slice(0, 24),
    world: sanitizeWorldId(params.get('world')),
  };
};
