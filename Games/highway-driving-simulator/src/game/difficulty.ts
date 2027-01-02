import { CONFIG, DensityPresetName } from './config';

/**
 * Difficulty selection: Easy / Medium / Hard map 1:1 onto the traffic
 * density presets in config (vehicle count, gaps, lane-change rate,
 * speed spread). Scoring is identical on every difficulty — instead,
 * best score/distance are kept separately per difficulty so runs are
 * only ever compared like-for-like.
 *
 * Persisted in localStorage under one key:
 *   { difficulty: 'medium',
 *     bests: { easy: {score, distanceM}, medium: {...}, hard: {...} } }
 * Parsing is defensive: missing/corrupt/invalid data falls back to
 * Medium with empty bests, and a legacy flat best ({bestScore,
 * bestDistanceM} or a bare difficulty string) migrates to Medium —
 * the density every run used before this menu existed.
 */

export type Difficulty = DensityPresetName;

export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

export const DIFFICULTY_META: Record<
  Difficulty,
  { label: string; description: string }
> = {
  easy: { label: 'Easy', description: 'Light traffic, big gaps' },
  medium: { label: 'Medium', description: 'Balanced traffic' },
  hard: { label: 'Hard', description: 'Heavy traffic, tight gaps' },
};

/** Vehicles kept on the road for a difficulty (from the density preset). */
export function difficultyVehicleCount(difficulty: Difficulty): number {
  return CONFIG.traffic.presets[difficulty].targetCount;
}

export interface BestRecord {
  score: number;
  distanceM: number;
}

export interface DifficultyData {
  difficulty: Difficulty;
  bests: Record<Difficulty, BestRecord>;
}

export const DIFFICULTY_STORAGE_KEY = 'highway.difficulty.v1';

const emptyBest = (): BestRecord => ({ score: 0, distanceM: 0 });

export function defaultDifficultyData(): DifficultyData {
  return {
    difficulty: 'medium',
    bests: { easy: emptyBest(), medium: emptyBest(), hard: emptyBest() },
  };
}

export function isDifficulty(value: unknown): value is Difficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

function saneNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function parseBest(value: unknown): BestRecord {
  if (!value || typeof value !== 'object') return emptyBest();
  const record = value as Record<string, unknown>;
  return {
    score: Math.floor(saneNumber(record.score)),
    distanceM: Math.floor(saneNumber(record.distanceM)),
  };
}

/** Parse a stored value of any shape into clean difficulty data. */
export function parseDifficultyData(raw: string | null): DifficultyData {
  const data = defaultDifficultyData();
  if (!raw) return data;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return data;
  }
  // Legacy: just the difficulty name.
  if (isDifficulty(parsed)) {
    data.difficulty = parsed;
    return data;
  }
  if (!parsed || typeof parsed !== 'object') return data;
  const record = parsed as Record<string, unknown>;
  if (isDifficulty(record.difficulty)) data.difficulty = record.difficulty;
  const bests = record.bests;
  if (bests && typeof bests === 'object') {
    for (const difficulty of DIFFICULTIES) {
      data.bests[difficulty] = parseBest(
        (bests as Record<string, unknown>)[difficulty],
      );
    }
  }
  // Legacy flat best from before difficulties existed: those runs were
  // all Medium density, so the record belongs to Medium.
  const legacyScore = saneNumber(record.bestScore);
  const legacyDistance = saneNumber(record.bestDistanceM);
  if (legacyScore > data.bests.medium.score) {
    data.bests.medium.score = Math.floor(legacyScore);
  }
  if (legacyDistance > data.bests.medium.distanceM) {
    data.bests.medium.distanceM = Math.floor(legacyDistance);
  }
  return data;
}

/**
 * Record a finished run against its difficulty. Best score and best
 * distance are tracked independently (your longest run may not be
 * your highest-scoring). Returns whether the score is a new best —
 * a first-ever scoring run counts, a zero score never does.
 */
export function recordBest(
  data: DifficultyData,
  difficulty: Difficulty,
  score: number,
  distanceM: number,
): boolean {
  const best = data.bests[difficulty];
  const cleanScore = Math.floor(saneNumber(score));
  const cleanDistance = Math.floor(saneNumber(distanceM));
  const isNewBest = cleanScore > 0 && cleanScore > best.score;
  if (cleanScore > best.score) best.score = cleanScore;
  if (cleanDistance > best.distanceM) best.distanceM = cleanDistance;
  return isNewBest;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadDifficultyData(
  storage: StorageLike | null = browserStorage(),
): DifficultyData {
  try {
    return parseDifficultyData(storage?.getItem(DIFFICULTY_STORAGE_KEY) ?? null);
  } catch {
    return defaultDifficultyData();
  }
}

export function saveDifficultyData(
  data: DifficultyData,
  storage: StorageLike | null = browserStorage(),
): void {
  try {
    storage?.setItem(DIFFICULTY_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Private mode / storage unavailable: choice just won't persist.
  }
}
