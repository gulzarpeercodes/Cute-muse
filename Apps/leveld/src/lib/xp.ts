import type { Difficulty, DurationType, Goal } from '../types';

// ---- Level curve -----------------------------------------------------------
// Level 1 starts at 0 XP. Each next level needs a bit more than the last:
// XP to go from level L to L+1 = 100 * L^1.5 (rounded to nearest 10).
export function xpForNextLevel(level: number): number {
  return Math.round((100 * Math.pow(level, 1.5)) / 10) * 10;
}

export interface LevelInfo {
  level: number;
  title: string;
  xpIntoLevel: number;
  xpNeededForNext: number;
  progressPercent: number;
}

export function levelFromXp(totalXp: number): LevelInfo {
  let level = 1;
  let remaining = Math.max(0, totalXp);
  while (remaining >= xpForNextLevel(level)) {
    remaining -= xpForNextLevel(level);
    level += 1;
  }
  const needed = xpForNextLevel(level);
  return {
    level,
    title: levelTitle(level),
    xpIntoLevel: remaining,
    xpNeededForNext: needed,
    progressPercent: Math.min(100, Math.round((remaining / needed) * 100)),
  };
}

// ---- XP awards -------------------------------------------------------------
const DIFFICULTY_BASE: Record<Difficulty, number> = {
  easy: 10, medium: 25, hard: 50, extreme: 100,
};

const DURATION_DAYS: Record<DurationType, number> = {
  daily: 1, weekly: 7, monthly: 30, yearly: 365, custom: 14,
};

// The XP a goal promises when created: difficulty scaled by duration
// (square root, so a yearly goal is worth more than a daily one but not
// 365x more). Shown on the goal card before completion.
export function promisedXp(difficulty: Difficulty, duration: DurationType): number {
  // Capped at 500 so one goal can never dwarf the whole level curve.
  return Math.min(500, Math.round(DIFFICULTY_BASE[difficulty] * Math.sqrt(DURATION_DAYS[duration])));
}

export const DAILY_XP_CAP = 500;

export interface XpAward { xp: number; note: string | null }

// Anti-exploit rules, applied at completion time:
// 1. A long/hard goal "completed" minutes after creation earns only 10% —
//    real goals take real time.
// 2. Total XP per day is capped, so creating+completing many trivial
//    goals in one day cannot farm levels.
export function xpAwardForGoal(
  goal: Pick<Goal, 'xp_reward' | 'difficulty' | 'duration_type' | 'created_at'>,
  xpEarnedToday: number,
  now = new Date(),
): XpAward {
  let xp = goal.xp_reward;
  let note: string | null = null;

  const ageMinutes = (now.getTime() - new Date(goal.created_at).getTime()) / 60000;
  const isAmbitious = goal.duration_type !== 'daily' || goal.difficulty === 'hard' || goal.difficulty === 'extreme';
  if (isAmbitious && ageMinutes < 30) {
    xp = Math.max(1, Math.round(xp * 0.1));
    note = 'Completed very soon after creation, so XP was reduced. Real goals take real time.';
  }

  const room = Math.max(0, DAILY_XP_CAP - xpEarnedToday);
  if (xp > room) {
    xp = room;
    note = `Daily XP cap (${DAILY_XP_CAP}) reached. Come back tomorrow to earn more.`;
  }
  return { xp, note };
}

// Sophisticated rank titles, one band per stretch of levels.
const LEVEL_TITLES: [number, string][] = [
  [30, 'Legend'], [20, 'Grandmaster'], [15, 'Master'], [10, 'Expert'],
  [7, 'Specialist'], [5, 'Adept'], [3, 'Apprentice'], [2, 'Explorer'],
  [1, 'Novice'],
];

export function levelTitle(level: number): string {
  for (const [min, title] of LEVEL_TITLES) {
    if (level >= min) return title;
  }
  return 'Novice';
}
