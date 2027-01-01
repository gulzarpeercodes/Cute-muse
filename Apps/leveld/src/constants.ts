export const CATEGORIES = [
  'Fitness', 'Education', 'Career', 'Financial growth', 'Reading',
  'Mental development', 'Personal discipline', 'Skills', 'Creativity', 'Other',
] as const;

export const DURATIONS = [
  { value: 'daily', label: 'Daily', days: 1 },
  { value: 'weekly', label: 'Weekly', days: 7 },
  { value: 'monthly', label: 'Monthly', days: 30 },
  { value: 'yearly', label: 'Yearly', days: 365 },
  { value: 'custom', label: 'Custom', days: 14 },
] as const;

export const DIFFICULTIES = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
  { value: 'extreme', label: 'Extreme' },
] as const;

// One line per day of the year, chosen by date — personal, not generic noise:
// each line points back at the user's own goal and reward.
export const MOTIVATION_LINES = [
  'Your future self is watching what you do today.',
  'Small progress, repeated daily, becomes a level-up.',
  'Discipline is choosing what you want most over what you want now.',
  'You set the reward. Now earn it.',
  'One honest step today beats a perfect plan tomorrow.',
  'Your streak is proof. Protect it.',
  'Nobody levels up by accident.',
  'Make today count toward the person you said you would become.',
];

export function motivationForToday(date = new Date()): string {
  const start = new Date(date.getFullYear(), 0, 0);
  const day = Math.floor((date.getTime() - start.getTime()) / 86400000);
  return MOTIVATION_LINES[day % MOTIVATION_LINES.length];
}

// Local calendar date (YYYY-MM-DD). Using UTC here made "today" wrong
// in the early morning in timezones ahead of UTC (e.g. IST).
export function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return isoDate(d);
}
