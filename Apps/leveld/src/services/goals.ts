import { supabase } from '../lib/supabase';
import { levelFromXp, promisedXp, xpAwardForGoal } from '../lib/xp';
import { awardAttributes, evaluateAchievements } from './progression';
import { createFeedEvent } from './social';
import { cooldownRemainingForGoal, cooldownWaitText, rememberTap } from './progressCooldown';
import type { AttributeGain } from '../lib/attributes';
import type { AchievementDef } from '../lib/achievements';
import { addDays, isoDate } from '../constants';
import type { Goal, GoalInput, GoalProgress, Profile, XpEvent } from '../types';

export async function listGoals(userId: string): Promise<Goal[]> {
  const { data, error } = await supabase
    .from('goals').select('*').eq('user_id', userId)
    .order('deadline', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Goal[];
}

export async function getGoal(id: string): Promise<Goal | null> {
  const { data, error } = await supabase.from('goals').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Goal | null;
}

export async function createGoal(userId: string, input: GoalInput): Promise<Goal> {
  const { data, error } = await supabase.from('goals').insert({
    ...input,
    user_id: userId,
    current_progress: 0,
    status: 'active',
    xp_reward: promisedXp(input.difficulty, input.duration_type),
  }).select().single();
  if (error) throw error;
  return data as Goal;
}

export async function updateGoal(id: string, input: GoalInput): Promise<Goal> {
  const { data, error } = await supabase.from('goals').update({
    ...input,
    xp_reward: promisedXp(input.difficulty, input.duration_type),
  }).eq('id', id).select().single();
  if (error) throw error;
  return data as Goal;
}

export async function setGoalStatus(id: string, status: 'active' | 'paused'): Promise<void> {
  const { error } = await supabase.from('goals').update({ status }).eq('id', id);
  if (error) throw error;
}

export async function deleteGoal(id: string): Promise<void> {
  const { error } = await supabase.from('goals').delete().eq('id', id);
  if (error) throw error;
}

export async function listProgress(userId: string): Promise<GoalProgress[]> {
  const { data, error } = await supabase
    .from('goal_progress').select('*').eq('user_id', userId)
    .order('created_at', { ascending: false }).limit(200);
  if (error) throw error;
  return (data ?? []) as GoalProgress[];
}

export async function listXpEvents(userId: string): Promise<XpEvent[]> {
  const { data, error } = await supabase
    .from('xp_events').select('*').eq('user_id', userId)
    .order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  return (data ?? []) as XpEvent[];
}

// Records that the user did some of this goal today, updates the goal
// total, and keeps the daily streak alive. Taps on the same goal must
// be at least an hour apart (Muhammad's rule) — a tap inside that
// hour is refused here as well as in the UI, so a mis-tap can't add
// an extra one.
const tapsInFlight = new Set<string>();

export async function logProgress(
  profile: Profile, goal: Goal, amount: number,
): Promise<Goal> {
  if (tapsInFlight.has(goal.id)) throw new Error('One moment — that tap is still saving.');
  tapsInFlight.add(goal.id);
  try {
    return await logProgressOnce(profile, goal, amount);
  } finally {
    tapsInFlight.delete(goal.id);
  }
}

async function logProgressOnce(
  profile: Profile, goal: Goal, amount: number,
): Promise<Goal> {
  const remaining = await cooldownRemainingForGoal(profile.id, goal.id);
  if (remaining > 0) throw new Error(cooldownWaitText(remaining));
  const { error: progressError } = await supabase.from('goal_progress').insert({
    goal_id: goal.id, user_id: profile.id, amount,
  });
  if (progressError) throw progressError;
  await rememberTap(profile.id, goal.id);

  // Progress can be corrected downward, but never below 0 or past the target.
  const next = Math.min(goal.target_value, Math.max(0, goal.current_progress + amount));
  const { data, error } = await supabase.from('goals')
    .update({ current_progress: next }).eq('id', goal.id).select().single();
  if (error) throw error;

  const streak = await touchStreak(profile);
  // Streak achievements can unlock from logging progress, not only from
  // completing goals. Failures here must not block logging progress.
  try {
    await evaluateAchievements({
      ...profile,
      current_streak: streak.current,
      longest_streak: streak.longest,
    });
  } catch { /* achievements are checked again on next completion */ }
  return data as Goal;
}

export async function touchStreak(
  profile: Profile,
): Promise<{ current: number; longest: number }> {
  const today = isoDate(new Date());
  if (profile.last_activity_date === today) {
    return { current: profile.current_streak, longest: profile.longest_streak };
  }
  const yesterday = addDays(today, -1);
  const streak = profile.last_activity_date === yesterday ? profile.current_streak + 1 : 1;
  const longest = Math.max(profile.longest_streak, streak);
  const { error } = await supabase.from('profiles').update({
    current_streak: streak,
    longest_streak: longest,
    last_activity_date: today,
  }).eq('id', profile.id);
  if (error) throw error;
  return { current: streak, longest };
}

export interface CompletionResult {
  xpEarned: number;
  note: string | null;
  attributeGains: AttributeGain[];
  achievementsUnlocked: AchievementDef[];
  levelBefore: number;
  levelAfter: number;
  leveledUp: boolean;
  newLevelTitle: string;
}

// Completes a goal and awards XP under the anti-exploit rules in lib/xp.ts.
// The xp_events table has a unique index per goal, so a goal can never
// award XP twice even if this is called again.
export async function completeGoal(profile: Profile, goal: Goal): Promise<CompletionResult> {
  // Already completed: never award XP twice or move completed_at.
  if (goal.status === 'completed') {
    const level = levelFromXp(profile.total_xp);
    return {
      xpEarned: 0, note: 'This goal was already completed.',
      attributeGains: [], achievementsUnlocked: [],
      levelBefore: level.level, levelAfter: level.level,
      leveledUp: false, newLevelTitle: level.title,
    };
  }
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const { data: todays, error: xpError } = await supabase
    .from('xp_events').select('amount').eq('user_id', profile.id)
    .gte('created_at', todayStart.toISOString());
  if (xpError) throw xpError;
  const earnedToday = (todays ?? []).reduce((sum, e) => sum + (e.amount as number), 0);

  const award = xpAwardForGoal(goal, earnedToday);

  const { data: updated, error: goalError } = await supabase.from('goals').update({
    status: 'completed',
    current_progress: Math.max(goal.current_progress, goal.target_value),
    completed_at: new Date().toISOString(),
  }).eq('id', goal.id).neq('status', 'completed').select('id');
  if (!goalError && (!updated || updated.length === 0)) {
    const level = levelFromXp(profile.total_xp);
    return {
      xpEarned: 0, note: 'This goal was already completed.',
      attributeGains: [], achievementsUnlocked: [],
      levelBefore: level.level, levelAfter: level.level,
      leveledUp: false, newLevelTitle: level.title,
    };
  }
  if (goalError) throw goalError;

  if (award.xp > 0) {
    const { error: eventError } = await supabase.from('xp_events').insert({
      user_id: profile.id, goal_id: goal.id, amount: award.xp, reason: 'goal_completed',
    });
    if (eventError) throw eventError;
    const { error: profileError } = await supabase.from('profiles')
      .update({ total_xp: profile.total_xp + award.xp }).eq('id', profile.id);
    if (profileError) throw profileError;
  }

  const streak = await touchStreak(profile);
  const newTotalXp = profile.total_xp + award.xp;
  const levelBefore = levelFromXp(profile.total_xp);
  const levelAfter = levelFromXp(newTotalXp);

  // Phase 2: attribute points + achievement checks. These never undo the
  // completion above; if phase2.sql has not been run they simply no-op.
  let attributeGains: AttributeGain[] = [];
  let achievementsUnlocked: AchievementDef[] = [];
  try {
    attributeGains = (await awardAttributes(profile, goal)).gains;
  } catch { /* shown as no gains; completion itself already saved */ }
  try {
    achievementsUnlocked = await evaluateAchievements(
      { ...profile, current_streak: streak.current, longest_streak: streak.longest },
      newTotalXp,
    );
  } catch { /* checked again on next progress/completion */ }

  // Phase 4: feed events at the user's chosen visibility (best-effort).
  await createFeedEvent(profile, 'goal_completed',
    `Completed a ${goal.duration_type} goal`, goal.title);
  if (levelAfter.level > levelBefore.level) {
    await createFeedEvent(profile, 'level_up',
      `Reached Level ${levelAfter.level}`, levelAfter.title);
  }

  return {
    xpEarned: award.xp,
    note: award.note,
    attributeGains,
    achievementsUnlocked,
    levelBefore: levelBefore.level,
    levelAfter: levelAfter.level,
    leveledUp: levelAfter.level > levelBefore.level,
    newLevelTitle: levelAfter.title,
  };
}
