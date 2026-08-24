import type { SagaStats } from './session';
import { DEFAULT_WORLD_ID, type WorldId } from '../world/worlds';

const KEY = 'ph-daily-v1';

export type DailyRecord = {
  date: string;
  world: WorldId;
  score: number;
  saga: SagaStats;
};

export function todayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

export function loadDailyRecord(date = todayUTC()): DailyRecord | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as DailyRecord;
    if (!r.world) r.world = DEFAULT_WORLD_ID;
    return r.date === date ? r : null;
  } catch {
    return null;
  }
}

export function saveDailyRecord(score: number, saga: SagaStats, date = todayUTC(), world: WorldId = DEFAULT_WORLD_ID): void {
  if (loadDailyRecord(date)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ date, world, score, saga } satisfies DailyRecord));
  } catch {
    // Storage is best-effort. The round still completes and can be shared.
  }
}

export function isPractice(date = todayUTC()): boolean {
  return loadDailyRecord(date) !== null;
}
