import { supabase } from '../lib/supabase';
import { levelFromXp } from '../lib/xp';
import { achievementByKey } from '../lib/achievements';
import { attributeGainsForGoal, ATTRIBUTE_KEYS, type AttributeKey } from '../lib/attributes';
import { dayKey } from './analytics';
import type { Goal } from '../types';

// Year Wrapped: computed only from rows that actually exist (goals,
// goal_progress, xp_events, user_achievements). Categories are reported
// as-is — "fitness goals completed", and reading totals only when the
// goal's unit really is pages/books. Nothing is invented.

export interface WrappedData {
  year: number;
  availableYears: number[];
  progressEntries: number;
  xpEarned: number;
  levelsGained: number;
  endLevel: number;
  goalsCompleted: number;
  byCategory: { category: string; count: number }[];
  fitnessCompleted: number;
  readingPages: number;
  readingBooks: number;
  longestStreakInYear: number;
  mostProductiveMonth: string | null;
  biggestAchievement: string | null;
  attributeGrowth: { key: AttributeKey; points: number }[];
  activeDays: number;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

export async function fetchWrapped(userId: string, year: number): Promise<WrappedData> {
  const [goalsRes, progressRes, xpRes, achRes] = await Promise.all([
    supabase.from('goals').select('*').eq('user_id', userId),
    supabase.from('goal_progress').select('goal_id, amount, created_at')
      .eq('user_id', userId).order('created_at', { ascending: true }),
    supabase.from('xp_events').select('amount, reason, created_at')
      .eq('user_id', userId).order('created_at', { ascending: true }),
    supabase.from('user_achievements').select('achievement_key, unlocked_at')
      .eq('user_id', userId),
  ]);
  if (goalsRes.error) throw goalsRes.error;
  if (progressRes.error) throw progressRes.error;
  if (xpRes.error) throw xpRes.error;
  // Achievements table needs phase2.sql; Wrapped still works without it.
  const achievements = achRes.error ? [] : (achRes.data ?? []);

  const goals = (goalsRes.data ?? []) as Goal[];
  const progress = (progressRes.data ?? []) as
    { goal_id: string; amount: number; created_at: string }[];
  const xpEvents = (xpRes.data ?? []) as
    { amount: number; reason: string; created_at: string }[];

  const years = new Set<number>([new Date().getFullYear()]);
  [...progress, ...xpEvents].forEach((r) => years.add(new Date(r.created_at).getFullYear()));
  goals.forEach((g) => {
    if (g.completed_at) years.add(new Date(g.completed_at).getFullYear());
  });

  const inYear = (iso: string | null) => !!iso && new Date(iso).getFullYear() === year;
  const yearProgress = progress.filter((p) => inYear(p.created_at));
  const yearXp = xpEvents.filter((e) => inYear(e.created_at));
  const xpBefore = xpEvents
    .filter((e) => new Date(e.created_at).getFullYear() < year)
    .reduce((s, e) => s + e.amount, 0);
  const xpEarned = yearXp.reduce((s, e) => s + e.amount, 0);
  const completed = goals.filter((g) => inYear(g.completed_at));

  const categoryCounts = new Map<string, number>();
  completed.forEach((g) => categoryCounts.set(g.category, (categoryCounts.get(g.category) ?? 0) + 1));

  const goalById = new Map(goals.map((g) => [g.id, g]));
  let readingPages = 0;
  let readingBooks = 0;
  for (const p of yearProgress) {
    const goal = goalById.get(p.goal_id);
    if (!goal || goal.category !== 'Reading') continue;
    const unit = goal.unit.toLowerCase();
    if (unit.includes('page')) readingPages += Number(p.amount);
    if (unit.includes('book')) readingBooks += Number(p.amount);
  }

  // Longest run of consecutive active days inside the year.
  const activeKeys = [...new Set(yearProgress.map((p) => dayKey(new Date(p.created_at))))].sort();
  let longest = activeKeys.length ? 1 : 0;
  let run = longest;
  for (let i = 1; i < activeKeys.length; i++) {
    const prev = new Date(activeKeys[i - 1] + 'T00:00:00').getTime();
    const cur = new Date(activeKeys[i] + 'T00:00:00').getTime();
    run = Math.round((cur - prev) / 86400000) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }

  const monthCounts = new Array(12).fill(0) as number[];
  yearProgress.forEach((p) => { monthCounts[new Date(p.created_at).getMonth()] += 1; });
  const bestMonth = Math.max(...monthCounts);

  const yearAchievements = achievements.filter((a) => inYear(a.unlocked_at as string));
  const biggest = yearAchievements.length
    ? achievementByKey(yearAchievements[yearAchievements.length - 1].achievement_key as string)?.title
      ?? (yearAchievements[yearAchievements.length - 1].achievement_key as string)
    : null;

  const growth = Object.fromEntries(ATTRIBUTE_KEYS.map((k) => [k, 0])) as
    Record<AttributeKey, number>;
  for (const goal of completed) {
    for (const gain of attributeGainsForGoal(goal, new Date(goal.completed_at ?? Date.now()))) {
      growth[gain.key] += gain.points;
    }
  }

  return {
    year,
    availableYears: [...years].sort((a, b) => b - a),
    progressEntries: yearProgress.length,
    xpEarned,
    levelsGained: Math.max(0, levelFromXp(xpBefore + xpEarned).level - levelFromXp(xpBefore).level),
    endLevel: levelFromXp(xpBefore + xpEarned).level,
    goalsCompleted: completed.length,
    byCategory: [...categoryCounts.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    fitnessCompleted: completed.filter((g) => g.category === 'Fitness').length,
    readingPages: Math.round(readingPages),
    readingBooks: Math.round(readingBooks),
    longestStreakInYear: longest,
    mostProductiveMonth: bestMonth > 0 ? MONTHS[monthCounts.indexOf(bestMonth)] : null,
    biggestAchievement: biggest,
    attributeGrowth: ATTRIBUTE_KEYS
      .map((key) => ({ key, points: growth[key] }))
      .filter((a) => a.points > 0)
      .sort((a, b) => b.points - a.points),
    activeDays: activeKeys.length,
  };
}

export function wrappedShareText(w: WrappedData, username: string | null): string {
  const lines = [
    `LEVELD — My ${w.year} Wrapped${username ? ` (@${username})` : ''}`,
    `Level ${w.endLevel} · ${w.xpEarned} XP earned · ${w.levelsGained} level${w.levelsGained === 1 ? '' : 's'} gained`,
    `${w.goalsCompleted} goals completed · ${w.progressEntries} progress entries · ${w.activeDays} active days`,
    `Longest streak: ${w.longestStreakInYear} days`,
  ];
  if (w.mostProductiveMonth) lines.push(`Most productive month: ${w.mostProductiveMonth}`);
  if (w.biggestAchievement) lines.push(`Biggest achievement: ${w.biggestAchievement}`);
  if (w.byCategory[0]) lines.push(`Top category: ${w.byCategory[0].category} (${w.byCategory[0].count})`);
  lines.push('Your Life. Your Level.');
  return lines.join('\n');
}
