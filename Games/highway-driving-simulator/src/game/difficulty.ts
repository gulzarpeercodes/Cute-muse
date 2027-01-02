import { CONFIG, DensityPresetName } from './config';

/**
 * Difficulty selection + local progression (Milestone 04).
 *
 * Easy / Medium / Hard are configurable profiles in config
 * (traffic.presets): vehicle count, spawn/following gaps, lane-change
 * rate, speed spread, traffic speed factor AND the score multiplier
 * (easy x1 / medium x2 / hard x3). Difficulty therefore changes the
 * actual traffic, not just the points.
 *
 * Persisted in localStorage under one versioned key:
 *   { version: 2, difficulty: 'medium',
 *     bests: { easy: {score, distanceM}, medium: {...}, hard: {...} },
 *     records: { highestScore, longestDistanceM, highestSpeedKmh,
 *                highestCombo, totalNearMisses, totalOvertakes,
 *                totalRuns } }
 *
 * Migration: version 1 (no version field) stored UNMULTIPLIED bests.
 * On first load under v2 the stored Medium best is scaled x2 and the
 * Hard best x3 exactly once, so an old record keeps the same value
 * relative to new multiplied scoring (a 9,558 Hard best becomes
 * 28,674 — the score that same run would earn today). Easy is x1 and
 * unchanged. The migrated data is written back with version: 2, so
 * re-loading never scales twice. Overall records are seeded from the
 * migrated bests. Legacy shapes (bare difficulty string, flat
 * {bestScore, bestDistanceM} from before difficulties existed) still
 * migrate: flat bests were Medium-density unmultiplied runs, so they
 * land in Medium and scale x2 like other v1 Medium bests.
 *
 * This module is the local-records boundary: a future account /
 * leaderboard layer can sync DifficultyData without touching scoring
 * or UI. No fake online leaderboard is shown anywhere.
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

/** Vehicles kept on the road for a difficulty (from the profile). */
export function difficultyVehicleCount(difficulty: Difficulty): number {
  return CONFIG.traffic.presets[difficulty].targetCount;
}

/** Score multiplier for a difficulty (easy x1 / medium x2 / hard x3). */
export function difficultyScoreMultiplier(difficulty: Difficulty): number {
  return CONFIG.traffic.presets[difficulty].scoreMultiplier;
}

export interface BestRecord {
  score: number;
  distanceM: number;
}

/** Lifetime local records across all difficulties. */
export interface PlayerRecords {
  highestScore: number;
  longestDistanceM: number;
  highestSpeedKmh: number;
  highestCombo: number;
  totalNearMisses: number;
  totalOvertakes: number;
  totalRuns: number;
}

export interface DifficultyData {
  version: 2;
  difficulty: Difficulty;
  bests: Record<Difficulty, BestRecord>;
  records: PlayerRecords;
}

export const DIFFICULTY_STORAGE_KEY = 'highway.difficulty.v1';

const emptyBest = (): BestRecord => ({ score: 0, distanceM: 0 });

const emptyRecords = (): PlayerRecords => ({
  highestScore: 0,
  longestDistanceM: 0,
  highestSpeedKmh: 0,
  highestCombo: 0,
  totalNearMisses: 0,
  totalOvertakes: 0,
  totalRuns: 0,
});

export function defaultDifficultyData(): DifficultyData {
  return {
    version: 2,
    difficulty: 'medium',
    bests: { easy: emptyBest(), medium: emptyBest(), hard: emptyBest() },
    records: emptyRecords(),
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

function parseRecords(value: unknown): PlayerRecords {
  const records = emptyRecords();
  if (!value || typeof value !== 'object') return records;
  const record = value as Record<string, unknown>;
  records.highestScore = Math.floor(saneNumber(record.highestScore));
  records.longestDistanceM = Math.floor(saneNumber(record.longestDistanceM));
  records.highestSpeedKmh = Math.floor(saneNumber(record.highestSpeedKmh));
  records.highestCombo = Math.floor(saneNumber(record.highestCombo));
  records.totalNearMisses = Math.floor(saneNumber(record.totalNearMisses));
  records.totalOvertakes = Math.floor(saneNumber(record.totalOvertakes));
  records.totalRuns = Math.floor(saneNumber(record.totalRuns));
  return records;
}

/** Parse a stored value of any shape into clean, current-version data. */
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

  const version = typeof record.version === 'number' ? record.version : 1;
  if (version >= 2) {
    data.records = parseRecords(record.records);
  } else {
    // v1 -> v2 migration (exactly once; the result is saved back as
    // version 2): scale unmultiplied bests to today's multiplied
    // scoring so old records keep their value. Easy is x1.
    data.bests.medium.score *= difficultyScoreMultiplier('medium');
    data.bests.hard.score *= difficultyScoreMultiplier('hard');
    // Seed overall records from what we know about past runs.
    data.records.highestScore = Math.max(
      data.bests.easy.score, data.bests.medium.score, data.bests.hard.score,
    );
    data.records.longestDistanceM = Math.max(
      data.bests.easy.distanceM,
      data.bests.medium.distanceM,
      data.bests.hard.distanceM,
    );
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

/** Stats of a finished run, as recorded into progression. */
export interface FinishedRun {
  score: number;
  distanceM: number;
  maxSpeedKmh: number;
  bestCombo: number;
  nearMissCount: number;
  overtakeCount: number;
}

export interface RecordRunResult {
  /** New best score for the run's difficulty. */
  newBest: boolean;
  /** New highest score across all difficulties. */
  newOverallBest: boolean;
}

/**
 * Record a finished run into per-difficulty bests + lifetime records.
 * Call exactly once per run (at game over); restarting never touches
 * records.
 */
export function recordRun(
  data: DifficultyData,
  difficulty: Difficulty,
  run: FinishedRun,
): RecordRunResult {
  const newBest = recordBest(data, difficulty, run.score, run.distanceM);
  const records = data.records;
  const cleanScore = Math.floor(saneNumber(run.score));
  const newOverallBest = cleanScore > 0 && cleanScore > records.highestScore;
  if (cleanScore > records.highestScore) records.highestScore = cleanScore;
  const distance = Math.floor(saneNumber(run.distanceM));
  if (distance > records.longestDistanceM) records.longestDistanceM = distance;
  const speed = Math.floor(saneNumber(run.maxSpeedKmh));
  if (speed > records.highestSpeedKmh) records.highestSpeedKmh = speed;
  const combo = Math.floor(saneNumber(run.bestCombo));
  if (combo > records.highestCombo) records.highestCombo = combo;
  records.totalNearMisses += Math.floor(saneNumber(run.nearMissCount));
  records.totalOvertakes += Math.floor(saneNumber(run.overtakeCount));
  records.totalRuns += 1;
  return { newBest, newOverallBest };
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
