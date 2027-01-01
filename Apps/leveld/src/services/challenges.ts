import { supabase } from '../lib/supabase';
import { addDays, isoDate } from '../constants';
import {
  cappedCheckinAmount, challengeProgress, damageForCheckin,
  type ChallengeTemplate,
} from '../lib/challenges';
import { DAILY_XP_CAP, levelFromXp } from '../lib/xp';
import { evaluateAchievements } from './progression';
import { touchStreak } from './goals';
import { createFeedEvent } from './social';
import type { ChallengeCheckin, Profile, UserChallenge } from '../types';

// Phase 5 tables only exist after supabase/phase5.sql is run.
export const PHASE5_SETUP_MESSAGE =
  'Challenges need the Phase 5 database update. Run supabase/phase5.sql in Supabase (after phase4.sql), then come back.';

function guard(error: { message?: string } | null): void {
  if (!error) return;
  const m = error.message ?? '';
  if (m.includes('user_challenges') || m.includes('challenge_checkins')
    || m.includes('user_challenge_id') || m.includes('schema cache')) {
    throw new Error(PHASE5_SETUP_MESSAGE);
  }
  throw error;
}

export interface MyChallenge {
  challenge: UserChallenge;
  checkins: ChallengeCheckin[];
}

export async function listMyChallenges(userId: string): Promise<MyChallenge[]> {
  const { data, error } = await supabase.from('user_challenges').select('*')
    .eq('user_id', userId).order('created_at', { ascending: false });
  guard(error);
  const challenges = (data ?? []) as UserChallenge[];
  if (challenges.length === 0) return [];
  const { data: checkins, error: checkinError } = await supabase
    .from('challenge_checkins').select('*').eq('user_id', userId)
    .order('checkin_date', { ascending: true });
  guard(checkinError);
  const all = (checkins ?? []) as ChallengeCheckin[];
  return challenges.map((challenge) => ({
    challenge,
    checkins: all.filter((x) => x.user_challenge_id === challenge.id),
  }));
}

export async function getMyChallenge(id: string): Promise<MyChallenge | null> {
  const { data, error } = await supabase.from('user_challenges').select('*')
    .eq('id', id).maybeSingle();
  guard(error);
  if (!data) return null;
  const { data: checkins, error: checkinError } = await supabase
    .from('challenge_checkins').select('*').eq('user_challenge_id', id)
    .order('checkin_date', { ascending: true });
  guard(checkinError);
  return {
    challenge: data as UserChallenge,
    checkins: (checkins ?? []) as ChallengeCheckin[],
  };
}

export async function joinChallenge(
  userId: string, template: ChallengeTemplate, personalReward: string | null,
): Promise<UserChallenge> {
  const today = isoDate(new Date());
  const { data, error } = await supabase.from('user_challenges').insert({
    user_id: userId,
    template_key: template.key,
    title: template.title,
    category: template.category,
    kind: template.kind,
    duration_days: template.durationDays,
    daily_target: template.dailyTarget,
    unit: template.unit,
    xp_reward: template.xpReward,
    personal_reward: personalReward?.trim() || template.suggestedReward,
    boss_name: template.bossName ?? null,
    boss_hp_max: template.bossHpMax ?? null,
    started_on: today,
    ends_on: addDays(today, template.durationDays - 1),
    status: 'active',
  }).select().single();
  if (error && (error.message ?? '').includes('user_challenges_one_active')) {
    throw new Error('You are already doing this challenge. Finish or abandon it first.');
  }
  guard(error);
  return data as UserChallenge;
}

export async function abandonChallenge(id: string): Promise<void> {
  const { error } = await supabase.from('user_challenges')
    .update({ status: 'abandoned' }).eq('id', id).eq('status', 'active');
  guard(error);
}

export async function claimChallengeReward(id: string): Promise<void> {
  const { error } = await supabase.from('user_challenges')
    .update({ reward_claimed_at: new Date().toISOString() }).eq('id', id);
  guard(error);
}

export interface CheckinResult {
  challenge: UserChallenge;
  checkins: ChallengeCheckin[];
  damageDealt: number;
  completed: boolean;
  xpEarned: number;
  xpNote: string | null;
  leveledUp: boolean;
  newLevel: number;
}

// One check-in per day (tapping again adds to today's amount, capped at
// double the daily target). Completing awards XP once — enforced by a
// unique index — under the same daily cap as goals, and finishing a long
// challenge implausibly fast reduces XP.
export async function checkIn(
  profile: Profile, mine: MyChallenge, amount: number,
): Promise<CheckinResult> {
  const { challenge } = mine;
  if (challenge.status !== 'active') throw new Error('This challenge is not active.');
  const today = isoDate(new Date());
  const existing = mine.checkins.find((x) => x.checkin_date === today);
  const newAmount = cappedCheckinAmount(challenge, (existing?.amount ?? 0) + amount);
  const damage = damageForCheckin(challenge, newAmount);
  const damageDealt = damage - (existing?.damage ?? 0);

  if (existing) {
    const { error } = await supabase.from('challenge_checkins')
      .update({ amount: newAmount, damage }).eq('id', existing.id);
    guard(error);
  } else {
    const { error } = await supabase.from('challenge_checkins').insert({
      user_challenge_id: challenge.id, user_id: profile.id,
      checkin_date: today, amount: newAmount, damage,
    });
    guard(error);
  }

  const streak = await touchStreak(profile).catch(() => null);
  const refreshed = await getMyChallenge(challenge.id);
  if (!refreshed) throw new Error('Check-in saved, but the challenge could not be reloaded.');
  const progress = challengeProgress(refreshed.challenge, refreshed.checkins, today);

  let xpEarned = 0;
  let xpNote: string | null = null;
  let completed = false;

  if (progress.complete) {
    completed = true;
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    const { data: todays } = await supabase.from('xp_events').select('amount')
      .eq('user_id', profile.id).gte('created_at', todayStart.toISOString());
    const earnedToday = (todays ?? []).reduce((s, e) => s + (e.amount as number), 0);

    xpEarned = challenge.xp_reward;
    const elapsedDays = Math.max(1, Math.round(
      (new Date(today + 'T00:00:00').getTime()
        - new Date(challenge.started_on + 'T00:00:00').getTime()) / 86400000) + 1);
    if (elapsedDays < Math.ceil(challenge.duration_days / 3)) {
      xpEarned = Math.max(1, Math.round(xpEarned * 0.25));
      xpNote = 'Finished far faster than the challenge length, so XP was reduced. Real challenges take real days.';
    }
    const room = Math.max(0, DAILY_XP_CAP - earnedToday);
    if (xpEarned > room) {
      xpEarned = room;
      xpNote = `Daily XP cap (${DAILY_XP_CAP}) reached.`;
    }

    const { error: statusError } = await supabase.from('user_challenges').update({
      status: 'completed', completed_at: new Date().toISOString(),
    }).eq('id', challenge.id);
    guard(statusError);

    if (xpEarned > 0) {
      const { error: eventError } = await supabase.from('xp_events').insert({
        user_id: profile.id, goal_id: null, user_challenge_id: challenge.id,
        amount: xpEarned,
        reason: challenge.kind === 'boss' ? 'boss_defeated' : 'challenge_completed',
      });
      guard(eventError);
      const { error: profileError } = await supabase.from('profiles')
        .update({ total_xp: profile.total_xp + xpEarned }).eq('id', profile.id);
      guard(profileError);
    }

    const updatedProfile = {
      ...profile,
      total_xp: profile.total_xp + xpEarned,
      current_streak: streak?.current ?? profile.current_streak,
      longest_streak: streak?.longest ?? profile.longest_streak,
    };
    try { await evaluateAchievements(updatedProfile); } catch { /* rechecked later */ }
    await createFeedEvent(
      updatedProfile,
      challenge.kind === 'boss' ? 'boss_defeated' : 'challenge_completed',
      challenge.kind === 'boss'
        ? `Defeated ${challenge.boss_name ?? challenge.title}`
        : `Completed ${challenge.title}`,
      challenge.personal_reward ? `Reward: ${challenge.personal_reward}` : undefined,
    );
    refreshed.challenge = { ...refreshed.challenge, status: 'completed' };
  }

  const levelBefore = levelFromXp(profile.total_xp).level;
  const newLevel = levelFromXp(profile.total_xp + xpEarned).level;
  return {
    challenge: refreshed.challenge,
    checkins: refreshed.checkins,
    damageDealt,
    completed,
    xpEarned,
    xpNote,
    leveledUp: newLevel > levelBefore,
    newLevel,
  };
}
