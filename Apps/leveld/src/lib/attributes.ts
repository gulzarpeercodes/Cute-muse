import type { Difficulty, DurationType, Goal } from '../types';
import { isoDate } from '../constants';

export const ATTRIBUTE_KEYS = [
  'strength', 'intelligence', 'discipline',
  'knowledge', 'consistency', 'creativity',
] as const;

export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];
export type Attributes = Record<AttributeKey, number>;

export const ATTRIBUTE_LABELS: Record<AttributeKey, string> = {
  strength: 'Strength',
  intelligence: 'Intelligence',
  discipline: 'Discipline',
  knowledge: 'Knowledge',
  consistency: 'Consistency',
  creativity: 'Creativity',
};

export function emptyAttributes(): Attributes {
  return {
    strength: 0, intelligence: 0, discipline: 0,
    knowledge: 0, consistency: 0, creativity: 0,
  };
}

export function normalizeAttributes(raw: unknown): Attributes {
  const base = emptyAttributes();
  if (raw && typeof raw === 'object') {
    for (const key of ATTRIBUTE_KEYS) {
      const value = (raw as Record<string, unknown>)[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        base[key] = Math.max(0, Math.round(value));
      }
    }
  }
  return base;
}

// Which attribute a goal category mainly trains.
const CATEGORY_ATTRIBUTE: Record<string, AttributeKey> = {
  Fitness: 'strength',
  Education: 'intelligence',
  Career: 'knowledge',
  'Financial growth': 'discipline',
  Reading: 'knowledge',
  'Mental development': 'intelligence',
  'Personal discipline': 'discipline',
  Skills: 'creativity',
  Creativity: 'creativity',
  Other: 'discipline',
};

const DIFFICULTY_POINTS: Record<Difficulty, number> = {
  easy: 2, medium: 4, hard: 7, extreme: 12,
};

const DURATION_MULTIPLIER: Record<DurationType, number> = {
  daily: 1, weekly: 1.5, monthly: 2.5, yearly: 5, custom: 1.5,
};

export interface AttributeGain { key: AttributeKey; points: number }

// Points earned for completing a goal: the category's attribute gets the
// main award, Discipline always gets a little (finishing is discipline),
// and finishing on or before the deadline also trains Consistency.
export function attributeGainsForGoal(
  goal: Pick<Goal, 'category' | 'difficulty' | 'duration_type' | 'deadline'>,
  now = new Date(),
): AttributeGain[] {
  const main = Math.max(
    1,
    Math.round(DIFFICULTY_POINTS[goal.difficulty] * DURATION_MULTIPLIER[goal.duration_type]),
  );
  const gains = new Map<AttributeKey, number>();
  const primary = CATEGORY_ATTRIBUTE[goal.category] ?? 'discipline';
  gains.set(primary, main);
  gains.set('discipline', (gains.get('discipline') ?? 0) + Math.max(1, Math.round(main / 3)));
  const today = isoDate(now);
  if (goal.deadline >= today) {
    gains.set('consistency', Math.max(1, Math.round(main / 2)));
  }
  return [...gains.entries()].map(([key, points]) => ({ key, points }));
}

export function applyGains(current: Attributes, gains: AttributeGain[]): Attributes {
  const next = { ...current };
  for (const gain of gains) next[gain.key] += gain.points;
  return next;
}

// Soft scale for progress bars: 100 points fills the bar, so early gains
// are visible and later growth still registers.
export function attributePercent(points: number): number {
  return Math.min(100, Math.round((points / 100) * 100));
}
