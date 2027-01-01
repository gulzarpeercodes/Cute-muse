export type DurationType = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
export type Difficulty = 'easy' | 'medium' | 'hard' | 'extreme';
export type GoalStatus = 'active' | 'paused' | 'completed';

export interface Profile {
  id: string;
  email: string | null;
  username: string | null;
  avatar_url: string | null;
  interests: string[];
  total_xp: number;
  current_streak: number;
  longest_streak: number;
  last_activity_date: string | null;
  onboarded: boolean;
  // Phase 2; absent until supabase/phase2.sql has been run.
  attributes?: Record<string, number> | null;
  // Phase 4; absent until supabase/phase4.sql has been run.
  display_name?: string | null;
  bio?: string | null;
  country?: string | null;
  is_public?: boolean;
  achievement_visibility?: Visibility;
  message_privacy?: MessagePrivacy;
  twin_opt_in?: boolean;
  created_at: string;
}

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: string;
  duration_type: DurationType;
  start_date: string;
  deadline: string;
  difficulty: Difficulty;
  target_value: number;
  current_progress: number;
  unit: string;
  xp_reward: number;
  personal_reward: string | null;
  status: GoalStatus;
  created_at: string;
  completed_at: string | null;
  // Phase 2; absent until supabase/phase2.sql has been run.
  reward_claimed_at?: string | null;
}

export interface GoalProgress {
  id: string;
  goal_id: string;
  user_id: string;
  amount: number;
  note: string | null;
  created_at: string;
}

export interface XpEvent {
  id: string;
  user_id: string;
  goal_id: string | null;
  user_challenge_id?: string | null;
  amount: number;
  reason: string;
  created_at: string;
}

export interface GoalInput {
  title: string;
  description: string | null;
  category: string;
  duration_type: DurationType;
  start_date: string;
  deadline: string;
  difficulty: Difficulty;
  target_value: number;
  unit: string;
  personal_reward: string | null;
}

export interface UserAchievement {
  user_id: string;
  achievement_key: string;
  unlocked_at: string;
}

export type Visibility = 'public' | 'friends' | 'private';
export type MessagePrivacy = 'friends' | 'nobody';

// Phase 4 fields live on Profile as optional (absent until phase4.sql runs).
export interface PublicProfile {
  id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  country: string | null;
  avatar_url: string | null;
  interests: string[];
  total_xp: number;
  current_streak: number;
  longest_streak: number;
  attributes: Record<string, number> | null;
  is_public: boolean;
  twin_opt_in: boolean;
  achievements_count: number;
  created_at: string;
}

export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted' | 'declined';
  created_at: string;
}

export interface FeedEvent {
  id: string;
  user_id: string;
  event_type: 'goal_completed' | 'achievement' | 'level_up' | 'challenge_completed' | 'boss_defeated';
  title: string;
  detail: string | null;
  visibility: Visibility;
  created_at: string;
  username?: string | null;
  reaction_count?: number;
  reacted_by_me?: boolean;
}

export interface Message {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface LeaderboardRow {
  user_id: string;
  username: string;
  display_name: string | null;
  country: string | null;
  total_xp: number;
  period_xp: number;
  current_streak: number;
  achievements_count: number;
  is_self: boolean;
}

export interface TwinSuggestion {
  user_id: string;
  username: string;
  display_name: string | null;
  country: string | null;
  interests: string[];
  total_xp: number;
  current_streak: number;
  achievements_count: number;
  compatibility: number;
  shared_interests: string[];
}

// Phase 5: challenges & boss battles (supabase/phase5.sql).
export type ChallengeKind = 'challenge' | 'boss';
export type ChallengeStatus = 'active' | 'completed' | 'abandoned';

export interface UserChallenge {
  id: string;
  user_id: string;
  template_key: string;
  title: string;
  category: string;
  kind: ChallengeKind;
  duration_days: number;
  daily_target: number;
  unit: string;
  xp_reward: number;
  personal_reward: string | null;
  boss_name: string | null;
  boss_hp_max: number | null;
  started_on: string;
  ends_on: string;
  status: ChallengeStatus;
  completed_at: string | null;
  reward_claimed_at: string | null;
  created_at: string;
}

export interface ChallengeCheckin {
  id: string;
  user_challenge_id: string;
  user_id: string;
  checkin_date: string;
  amount: number;
  damage: number;
  created_at: string;
}
