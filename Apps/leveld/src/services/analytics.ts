import { supabase } from '../lib/supabase';
import { attributeGainsForGoal, ATTRIBUTE_KEYS, type AttributeKey } from '../lib/attributes';
import type { Goal } from '../types';

// Phase 3 analytics. Everything is computed from real rows in goals,
// goal_progress and xp_events — no new tables needed. Queries are
// date-range filtered (last 365 days) and select only needed columns.

export interface ProgressRow { goal_id: string; amount: number; created_at: string }
export interface XpRow { amount: number; reason: string; created_at: string }

export interface AnalyticsData {
  goals: Goal[];
  progress: ProgressRow[];
  xpEvents: XpRow[];
}

export type RangeKey = 'week' | 'month' | 'year';
export const RANGE_DAYS: Record<RangeKey, number> = { week: 7, month: 30, year: 365 };

/** Local YYYY-MM-DD key (not UTC, so evenings count on the right day). */
export function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function startOfDay(d = new Date()): Date {
  const copy = new Date(d); copy.setHours(0, 0, 0, 0); return copy;
}

export function addDaysTo(date: Date, days: number): Date {
  const copy = startOfDay(date); copy.setDate(copy.getDate() + days); return copy;
}

export async function fetchAnalytics(userId: string): Promise<AnalyticsData> {
  const since = addDaysTo(new Date(), -364).toISOString();
  const [goalsRes, progressRes, xpRes] = await Promise.all([
    supabase.from('goals').select('*').eq('user_id', userId),
    supabase.from('goal_progress').select('goal_id, amount, created_at')
      .eq('user_id', userId).gte('created_at', since)
      .order('created_at', { ascending: true }),
    supabase.from('xp_events').select('amount, reason, created_at')
      .eq('user_id', userId).gte('created_at', since)
      .order('created_at', { ascending: true }),
  ]);
  if (goalsRes.error) throw goalsRes.error;
  if (progressRes.error) throw progressRes.error;
  if (xpRes.error) throw xpRes.error;
  return {
    goals: (goalsRes.data ?? []) as Goal[],
    progress: (progressRes.data ?? []) as ProgressRow[],
    xpEvents: (xpRes.data ?? []) as XpRow[],
  };
}

export interface DayActivity {
  date: Date;
  key: string;
  entries: number;   // progress logs that day
  xp: number;        // XP earned that day
  intensity: number; // entries + completions, for the heatmap
}

/** One entry per day for the last `days` days, oldest first. */
export function dailyActivity(data: AnalyticsData, days: number): DayActivity[] {
  const byKey = new Map<string, DayActivity>();
  const today = startOfDay();
  for (let i = days - 1; i >= 0; i--) {
    const date = addDaysTo(today, -i);
    byKey.set(dayKey(date), { date, key: dayKey(date), entries: 0, xp: 0, intensity: 0 });
  }
  for (const p of data.progress) {
    const day = byKey.get(dayKey(new Date(p.created_at)));
    if (day) { day.entries += 1; day.intensity += 1; }
  }
  for (const e of data.xpEvents) {
    const day = byKey.get(dayKey(new Date(e.created_at)));
    if (day) { day.xp += e.amount; day.intensity += 1; }
  }
  return [...byKey.values()];
}

export interface RangeStats {
  xpEarned: number;
  goalsCompleted: number;
  progressEntries: number;
  activeDays: number;
  bestCategory: string | null;
  mostActiveWeekday: string | null;
  attributeGains: Record<AttributeKey, number>;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function rangeStats(data: AnalyticsData, from: Date, to: Date): RangeStats {
  const inRange = (iso: string | null) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return t >= from.getTime() && t < to.getTime();
  };
  const completed = data.goals.filter((g) => inRange(g.completed_at));
  const progress = data.progress.filter((p) => inRange(p.created_at));
  const xp = data.xpEvents.filter((e) => inRange(e.created_at));

  const activeKeys = new Set<string>();
  progress.forEach((p) => activeKeys.add(dayKey(new Date(p.created_at))));
  xp.forEach((e) => activeKeys.add(dayKey(new Date(e.created_at))));

  // Best category: most completed goals; if none completed, most progress.
  const categoryCounts = new Map<string, number>();
  const goalCategory = new Map(data.goals.map((g) => [g.id, g.category]));
  if (completed.length > 0) {
    completed.forEach((g) => categoryCounts.set(g.category, (categoryCounts.get(g.category) ?? 0) + 1));
  } else {
    progress.forEach((p) => {
      const cat = goalCategory.get(p.goal_id);
      if (cat) categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
    });
  }
  const bestCategory = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const weekdayCounts = new Array(7).fill(0) as number[];
  progress.forEach((p) => { weekdayCounts[new Date(p.created_at).getDay()] += 1; });
  const bestWeekday = Math.max(...weekdayCounts);
  const mostActiveWeekday = bestWeekday > 0 ? WEEKDAYS[weekdayCounts.indexOf(bestWeekday)] : null;

  // Attribute growth in the period, derived from the goals completed then
  // (same rules that awarded the points — see lib/attributes.ts).
  const attributeGains = Object.fromEntries(
    ATTRIBUTE_KEYS.map((k) => [k, 0]),
  ) as Record<AttributeKey, number>;
  for (const goal of completed) {
    for (const gain of attributeGainsForGoal(goal, new Date(goal.completed_at ?? Date.now()))) {
      attributeGains[gain.key] += gain.points;
    }
  }

  return {
    xpEarned: xp.reduce((sum, e) => sum + e.amount, 0),
    goalsCompleted: completed.length,
    progressEntries: progress.length,
    activeDays: activeKeys.size,
    bestCategory,
    mostActiveWeekday,
    attributeGains,
  };
}

export interface Report extends RangeStats {
  label: string;
  completionRate: number; // % of all goals ever created that are completed
  hasData: boolean;
}

export function buildReport(
  data: AnalyticsData, label: string, from: Date, to: Date,
): Report {
  const stats = rangeStats(data, from, to);
  const completedTotal = data.goals.filter((g) => g.status === 'completed').length;
  return {
    ...stats,
    label,
    completionRate: data.goals.length === 0
      ? 0
      : Math.round((completedTotal / data.goals.length) * 100),
    hasData: stats.progressEntries > 0 || stats.goalsCompleted > 0 || stats.xpEarned > 0,
  };
}

/** Monday-start week containing `date`. */
export function weekBounds(date = new Date()): { from: Date; to: Date } {
  const day = startOfDay(date);
  const mondayOffset = (day.getDay() + 6) % 7;
  const from = addDaysTo(day, -mondayOffset);
  return { from, to: addDaysTo(from, 7) };
}

export function monthBounds(date = new Date()): { from: Date; to: Date } {
  const from = new Date(date.getFullYear(), date.getMonth(), 1);
  const to = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  return { from, to };
}

/** Streak runs derived from real active days (last 365 days of data). */
export function streakHistory(data: AnalyticsData): {
  activeDayKeys: Set<string>;
  longestRun: number;
  recentDays: { key: string; label: string; active: boolean }[];
} {
  const activeDayKeys = new Set<string>();
  data.progress.forEach((p) => activeDayKeys.add(dayKey(new Date(p.created_at))));
  data.xpEvents.forEach((e) => activeDayKeys.add(dayKey(new Date(e.created_at))));

  let longestRun = 0;
  let run = 0;
  const sorted = [...activeDayKeys].sort();
  let previous: Date | null = null;
  for (const key of sorted) {
    const date = new Date(key + 'T00:00:00');
    run = previous && Math.round((date.getTime() - previous.getTime()) / 86400000) === 1 ? run + 1 : 1;
    longestRun = Math.max(longestRun, run);
    previous = date;
  }

  const recentDays = Array.from({ length: 14 }, (_, i) => {
    const date = addDaysTo(new Date(), -(13 - i));
    const key = dayKey(date);
    return { key, label: 'SMTWTFS'[date.getDay()], active: activeDayKeys.has(key) };
  });

  return { activeDayKeys, longestRun, recentDays };
}

/** Small Home-screen teaser: this week's XP and active days. */
export async function weekTeaser(
  userId: string,
): Promise<{ xpThisWeek: number; activeDaysThisWeek: number }> {
  const { from } = weekBounds();
  const [progressRes, xpRes] = await Promise.all([
    supabase.from('goal_progress').select('created_at')
      .eq('user_id', userId).gte('created_at', from.toISOString()),
    supabase.from('xp_events').select('amount, created_at')
      .eq('user_id', userId).gte('created_at', from.toISOString()),
  ]);
  if (progressRes.error) throw progressRes.error;
  if (xpRes.error) throw xpRes.error;
  const active = new Set<string>();
  (progressRes.data ?? []).forEach((p) => active.add(dayKey(new Date(p.created_at as string))));
  (xpRes.data ?? []).forEach((e) => active.add(dayKey(new Date(e.created_at as string))));
  return {
    xpThisWeek: (xpRes.data ?? []).reduce((sum, e) => sum + (e.amount as number), 0),
    activeDaysThisWeek: active.size,
  };
}
