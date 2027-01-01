export interface UserStats {
  completedGoals: number;
  progressEntries: number;
  currentStreak: number;
  longestStreak: number;
  level: number;
  totalXp: number;
  readingCompleted: number;
  fitnessCompleted: number;
  rewardsClaimed: number;
}

export interface AchievementDef {
  key: string;
  title: string;
  description: string;
  symbol: string;
  isUnlocked: (stats: UserStats) => boolean;
  progress: (stats: UserStats) => string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    key: 'first_goal', title: 'First Goal Completed', symbol: '◆',
    description: 'Complete your first goal.',
    isUnlocked: (s) => s.completedGoals >= 1,
    progress: (s) => `${Math.min(s.completedGoals, 1)} / 1 goals`,
  },
  {
    key: 'goals_10', title: 'Getting Serious', symbol: '◆',
    description: 'Complete 10 goals.',
    isUnlocked: (s) => s.completedGoals >= 10,
    progress: (s) => `${Math.min(s.completedGoals, 10)} / 10 goals`,
  },
  {
    key: 'goals_25', title: 'Goal Finisher', symbol: '◆',
    description: 'Complete 25 goals.',
    isUnlocked: (s) => s.completedGoals >= 25,
    progress: (s) => `${Math.min(s.completedGoals, 25)} / 25 goals`,
  },
  {
    key: 'streak_7', title: 'Seven-Day Streak', symbol: '▲',
    description: 'Do some of a goal 7 days in a row.',
    isUnlocked: (s) => s.longestStreak >= 7,
    progress: (s) => `${Math.min(s.longestStreak, 7)} / 7 days`,
  },
  {
    key: 'discipline_30', title: '30-Day Discipline', symbol: '▲',
    description: 'Keep a 30-day streak.',
    isUnlocked: (s) => s.longestStreak >= 30,
    progress: (s) => `${Math.min(s.longestStreak, 30)} / 30 days`,
  },
  {
    key: 'reading_master', title: 'Reading Master', symbol: '▣',
    description: 'Complete 10 Reading goals.',
    isUnlocked: (s) => s.readingCompleted >= 10,
    progress: (s) => `${Math.min(s.readingCompleted, 10)} / 10 reading goals`,
  },
  {
    key: 'fitness_warrior', title: 'Fitness Warrior', symbol: '▣',
    description: 'Complete 10 Fitness goals.',
    isUnlocked: (s) => s.fitnessCompleted >= 10,
    progress: (s) => `${Math.min(s.fitnessCompleted, 10)} / 10 fitness goals`,
  },
  {
    key: 'tasks_100', title: '100 Tasks Completed', symbol: '●',
    description: 'Do some of a goal 100 times.',
    isUnlocked: (s) => s.progressEntries >= 100,
    progress: (s) => `${Math.min(s.progressEntries, 100)} / 100 times`,
  },
  {
    key: 'level_5', title: 'Level 5 Reached', symbol: '★',
    description: 'Reach Level 5.',
    isUnlocked: (s) => s.level >= 5,
    progress: (s) => `Level ${Math.min(s.level, 5)} / 5`,
  },
  {
    key: 'level_10', title: 'Level 10 Reached', symbol: '★',
    description: 'Reach Level 10.',
    isUnlocked: (s) => s.level >= 10,
    progress: (s) => `Level ${Math.min(s.level, 10)} / 10`,
  },
  {
    key: 'xp_1000', title: '1,000 XP', symbol: '★',
    description: 'Earn 1,000 total XP.',
    isUnlocked: (s) => s.totalXp >= 1000,
    progress: (s) => `${Math.min(s.totalXp, 1000)} / 1,000 XP`,
  },
  {
    key: 'first_reward', title: 'Reward Earned', symbol: '⬢',
    description: 'Claim your first personal reward.',
    isUnlocked: (s) => s.rewardsClaimed >= 1,
    progress: (s) => `${Math.min(s.rewardsClaimed, 1)} / 1 rewards`,
  },
];

export function achievementByKey(key: string): AchievementDef | undefined {
  return ACHIEVEMENTS.find((a) => a.key === key);
}
