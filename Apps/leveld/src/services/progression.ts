import { supabase } from '../lib/supabase';
import {
  applyGains, attributeGainsForGoal, normalizeAttributes,
  type AttributeGain, type Attributes,
} from '../lib/attributes';
import { ACHIEVEMENTS, type AchievementDef, type UserStats } from '../lib/achievements';
import { levelFromXp } from '../lib/xp';
import type { Goal, Profile, UserAchievement } from '../types';
import { createFeedEvent } from './social';

// Phase 2 tables/columns only exist after supabase/phase2.sql is run.
// Until then these functions degrade gracefully (return empty / warn)
// instead of breaking Phase 1 flows.
function isMissingPhase2(error: { message?: string } | null): boolean {
  const message = error?.message ?? '';
  return message.includes('user_achievements')
    || message.includes('attributes')
    || message.includes('reward_claimed_at')
    || message.includes('schema cache');
}

export async function listAchievements(userId: string): Promise<UserAchievement[]> {
  const { data, error } = await supabase
    .from('user_achievements').select('*').eq('user_id', userId)
    .order('unlocked_at', { ascending: true });
  if (error) {
    if (isMissingPhase2(error)) return [];
    throw error;
  }
  return (data ?? []) as UserAchievement[];
}

export async function computeStats(
  profile: Profile, totalXpOverride?: number,
): Promise<UserStats> {
  const [{ data: goals, error: goalsError }, { count, error: countError }] =
    await Promise.all([
      supabase.from('goals')
        .select('status, category, reward_claimed_at')
        .eq('user_id', profile.id),
      supabase.from('goal_progress')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', profile.id),
    ]);
  if (goalsError) throw goalsError;
  if (countError) throw countError;
  const rows = (goals ?? []) as {
    status: string; category: string; reward_claimed_at?: string | null;
  }[];
  const completed = rows.filter((g) => g.status === 'completed');
  const totalXp = totalXpOverride ?? profile.total_xp;
  return {
    completedGoals: completed.length,
    progressEntries: count ?? 0,
    currentStreak: profile.current_streak,
    longestStreak: profile.longest_streak,
    level: levelFromXp(totalXp).level,
    totalXp,
    readingCompleted: completed.filter((g) => g.category === 'Reading').length,
    fitnessCompleted: completed.filter((g) => g.category === 'Fitness').length,
    rewardsClaimed: rows.filter((g) => g.reward_claimed_at).length,
  };
}

// Unlocks any achievements the stats now satisfy; returns only the newly
// unlocked ones so the UI can celebrate them.
export async function evaluateAchievements(
  profile: Profile, totalXpOverride?: number,
): Promise<AchievementDef[]> {
  const [stats, existing] = await Promise.all([
    computeStats(profile, totalXpOverride),
    listAchievements(profile.id),
  ]);
  const have = new Set(existing.map((a) => a.achievement_key));
  const newly = ACHIEVEMENTS.filter((a) => !have.has(a.key) && a.isUnlocked(stats));
  if (newly.length === 0) return [];
  const { error } = await supabase.from('user_achievements').insert(
    newly.map((a) => ({ user_id: profile.id, achievement_key: a.key })),
  );
  if (error) {
    if (isMissingPhase2(error)) return [];
    throw error;
  }
  // Phase 4: share unlocks to the feed at the user's chosen visibility.
  for (const a of newly) {
    await createFeedEvent(profile, 'achievement', `Unlocked ${a.title}`, a.description);
  }
  return newly;
}

// Awards attribute points for a completed goal and persists the new totals.
// Returns the gains (for the celebration) even if phase2.sql is not run yet,
// with persisted=false so the UI can be honest about it.
export async function awardAttributes(
  profile: Profile, goal: Goal,
): Promise<{ gains: AttributeGain[]; attributes: Attributes; persisted: boolean }> {
  const gains = attributeGainsForGoal(goal);
  const attributes = applyGains(normalizeAttributes(profile.attributes), gains);
  const { error } = await supabase.from('profiles')
    .update({ attributes }).eq('id', profile.id);
  if (error) {
    if (isMissingPhase2(error)) return { gains, attributes, persisted: false };
    throw error;
  }
  return { gains, attributes, persisted: true };
}

export async function claimReward(goalId: string): Promise<void> {
  const { error } = await supabase.from('goals')
    .update({ reward_claimed_at: new Date().toISOString() }).eq('id', goalId);
  if (error) {
    if (isMissingPhase2(error)) {
      throw new Error(
        'Rewards need the Phase 2 database update. Run supabase/phase2.sql in Supabase, then try again.',
      );
    }
    throw error;
  }
}
