import type { ChallengeCheckin, ChallengeKind, UserChallenge } from '../types';

// Built-in challenge templates. These are real, joinable challenges defined
// in code; joining one creates a row in user_challenges (phase5.sql), and
// daily check-ins are stored per user. Nothing here is mock data.
export interface ChallengeTemplate {
  key: string;
  title: string;
  description: string;
  category: string;
  kind: ChallengeKind;
  durationDays: number;
  dailyTarget: number;
  unit: string;
  xpReward: number;
  suggestedReward: string;
  bossName?: string;
  bossHpMax?: number;
}

export const CHALLENGE_TEMPLATES: ChallengeTemplate[] = [
  {
    key: 'reading_7', title: '7-Day Reading', category: 'Reading', kind: 'challenge',
    description: 'Read every day for a week. Small pages, daily proof.',
    durationDays: 7, dailyTarget: 10, unit: 'pages', xpReward: 80,
    suggestedReward: 'Buy a new book',
  },
  {
    key: 'fitness_30', title: '30-Day Fitness', category: 'Fitness', kind: 'challenge',
    description: 'Move for 30 minutes a day for 30 days. Consistency over intensity.',
    durationDays: 30, dailyTarget: 30, unit: 'minutes', xpReward: 300,
    suggestedReward: 'Buy new training shoes',
  },
  {
    key: 'discipline_21', title: '21-Day Discipline', category: 'Personal discipline', kind: 'challenge',
    description: 'One focused hour a day, no phone, for 21 days.',
    durationDays: 21, dailyTarget: 1, unit: 'hours', xpReward: 220,
    suggestedReward: 'A guilt-free day out',
  },
  {
    key: 'study_14', title: '14-Day Study Sprint', category: 'Education', kind: 'challenge',
    description: 'Two focused study hours a day for two weeks.',
    durationDays: 14, dailyTarget: 2, unit: 'hours', xpReward: 180,
    suggestedReward: 'A favourite meal',
  },
  {
    key: 'boss_fitness_30', title: 'Boss Battle: The Iron Month', category: 'Fitness', kind: 'boss',
    description: 'Thirty days of training against one opponent: the version of you that quits. Every workout deals damage.',
    durationDays: 30, dailyTarget: 30, unit: 'minutes', xpReward: 450,
    suggestedReward: 'Buy new training shoes', bossName: 'The Iron Month', bossHpMax: 900,
  },
  {
    key: 'boss_discipline_30', title: 'Boss Battle: The Quiet War', category: 'Personal discipline', kind: 'boss',
    description: 'Thirty days of one disciplined hour. The boss is distraction itself; each day you show up, it weakens.',
    durationDays: 30, dailyTarget: 1, unit: 'hours', xpReward: 450,
    suggestedReward: 'Plan a small trip', bossName: 'The Quiet War', bossHpMax: 900,
  },
];

export function templateByKey(key: string): ChallengeTemplate | undefined {
  return CHALLENGE_TEMPLATES.find((t) => t.key === key);
}

export function challengeTargetTotal(c: Pick<UserChallenge, 'duration_days' | 'daily_target'>): number {
  return c.duration_days * c.daily_target;
}

// A check-in can count at most double the daily target, so a challenge
// cannot be finished in one sitting.
export function cappedCheckinAmount(
  c: Pick<UserChallenge, 'daily_target'>, amount: number,
): number {
  return Math.max(0, Math.min(amount, c.daily_target * 2));
}

export function damageForCheckin(
  c: Pick<UserChallenge, 'daily_target' | 'duration_days' | 'boss_hp_max'>,
  amount: number,
): number {
  if (!c.boss_hp_max) return 0;
  const capped = cappedCheckinAmount(c, amount);
  return Math.round((c.boss_hp_max * capped) / challengeTargetTotal(c));
}

export interface ChallengeProgress {
  totalAmount: number;
  checkinDays: number;
  percent: number;
  damageDealt: number;
  hpRemaining: number | null;
  checkedInToday: boolean;
  daysLeft: number;
  complete: boolean;
}

export function challengeProgress(
  c: UserChallenge, checkins: ChallengeCheckin[], todayIso: string,
): ChallengeProgress {
  const totalAmount = checkins.reduce((s, x) => s + Number(x.amount), 0);
  const damageDealt = checkins.reduce((s, x) => s + Number(x.damage), 0);
  const target = challengeTargetTotal(c);
  const daysLeft = Math.max(
    0,
    Math.round((new Date(c.ends_on + 'T00:00:00').getTime()
      - new Date(todayIso + 'T00:00:00').getTime()) / 86400000),
  );
  return {
    totalAmount,
    checkinDays: checkins.length,
    percent: Math.min(100, Math.round((totalAmount / target) * 100)),
    damageDealt,
    hpRemaining: c.boss_hp_max ? Math.max(0, c.boss_hp_max - damageDealt) : null,
    checkedInToday: checkins.some((x) => x.checkin_date === todayIso),
    daysLeft,
    complete: totalAmount >= target,
  };
}
