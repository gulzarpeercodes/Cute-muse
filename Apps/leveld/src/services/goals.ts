import { supabase } from '../lib/supabase';
import { promisedXp, xpAwardForGoal } from '../lib/xp';
import { isoDate } from '../constants';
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

// Logs progress, updates the goal total, and keeps the daily streak alive.
export async function logProgress(
  profile: Profile, goal: Goal, amount: number,
): Promise<Goal> {
  const { error: progressError } = await supabase.from('goal_progress').insert({
    goal_id: goal.id, user_id: profile.id, amount,
  });
  if (progressError) throw progressError;

  const next = Math.max(0, goal.current_progress + amount);
  const { data, error } = await supabase.from('goals')
    .update({ current_progress: next }).eq('id', goal.id).select().single();
  if (error) throw error;

  await touchStreak(profile);
  return data as Goal;
}

async function touchStreak(profile: Profile): Promise<void> {
  const today = isoDate(new Date());
  if (profile.last_activity_date === today) return;
  const yesterday = isoDate(new Date(Date.now() - 86400000));
  const streak = profile.last_activity_date === yesterday ? profile.current_streak + 1 : 1;
  await supabase.from('profiles').update({
    current_streak: streak,
    longest_streak: Math.max(profile.longest_streak, streak),
    last_activity_date: today,
  }).eq('id', profile.id);
}

export interface CompletionResult { xpEarned: number; note: string | null }

// Completes a goal and awards XP under the anti-exploit rules in lib/xp.ts.
// The xp_events table has a unique index per goal, so a goal can never
// award XP twice even if this is called again.
export async function completeGoal(profile: Profile, goal: Goal): Promise<CompletionResult> {
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const { data: todays, error: xpError } = await supabase
    .from('xp_events').select('amount').eq('user_id', profile.id)
    .gte('created_at', todayStart.toISOString());
  if (xpError) throw xpError;
  const earnedToday = (todays ?? []).reduce((sum, e) => sum + (e.amount as number), 0);

  const award = xpAwardForGoal(goal, earnedToday);

  const { error: goalError } = await supabase.from('goals').update({
    status: 'completed',
    current_progress: Math.max(goal.current_progress, goal.target_value),
    completed_at: new Date().toISOString(),
  }).eq('id', goal.id);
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

  await touchStreak(profile);
  return { xpEarned: award.xp, note: award.note };
}
