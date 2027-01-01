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
