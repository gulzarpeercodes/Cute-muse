import { addDays, isoDate } from '../constants';
import type { Goal, GoalInput, Profile } from '../types';

// LEVELD Coach: honest, rule-based guidance computed from the user's real
// goals and profile. There is no external AI call and no fake "AI" — every
// line below references actual data. To plug in a real LLM later, add an
// EXPO_PUBLIC_COACH_API_URL / key via .env and send the same summary this
// module builds (see README); never ship a secret key in the app.

export interface CoachInsight {
  kind: 'focus' | 'pace' | 'streak' | 'encouragement' | 'start';
  title: string;
  body: string;
  goalId?: string;
}

function daysUntil(iso: string, todayIso: string): number {
  return Math.round(
    (new Date(iso + 'T00:00:00').getTime() - new Date(todayIso + 'T00:00:00').getTime()) / 86400000,
  );
}

export function goalPace(goal: Goal, todayIso: string): {
  percent: number; timePercent: number; status: 'done' | 'on-track' | 'behind' | 'overdue';
  perDayNeeded: number;
} {
  const percent = goal.status === 'completed'
    ? 100
    : Math.min(100, Math.round((goal.current_progress / Math.max(1, goal.target_value)) * 100));
  const totalDays = Math.max(1, daysUntil(goal.deadline, goal.start_date) + 1);
  const elapsed = Math.min(totalDays, Math.max(0, daysUntil(todayIso, goal.start_date) + 1));
  const timePercent = Math.round((elapsed / totalDays) * 100);
  const daysLeft = daysUntil(goal.deadline, todayIso);
  const remaining = Math.max(0, goal.target_value - goal.current_progress);
  const status = goal.status === 'completed' ? 'done'
    : daysLeft < 0 ? 'overdue'
    : percent + 10 >= timePercent ? 'on-track' : 'behind';
  return {
    percent, timePercent, status,
    perDayNeeded: daysLeft >= 0 ? remaining / (daysLeft + 1) : remaining,
  };
}

export function coachInsights(
  profile: Profile | null, goals: Goal[], todayIso = isoDate(new Date()),
): CoachInsight[] {
  const active = goals.filter((g) => g.status === 'active');
  const insights: CoachInsight[] = [];

  if (active.length === 0) {
    insights.push({
      kind: 'start',
      title: 'Start with one honest goal',
      body: profile?.interests?.length
        ? `You chose ${profile.interests.slice(0, 2).join(' and ')} to improve. Pick one template below — small enough to finish, real enough to matter — and write the reward you will earn.`
        : 'Pick one template below — small enough to finish, real enough to matter — and write the reward you will earn.',
    });
    return insights;
  }

  const sorted = [...active].sort((a, b) => a.deadline.localeCompare(b.deadline));
  const nearest = sorted[0];
  const nearestDays = daysUntil(nearest.deadline, todayIso);
  const pace = goalPace(nearest, todayIso);
  insights.push({
    kind: 'focus',
    title: nearestDays < 0
      ? `"${nearest.title}" is overdue`
      : nearestDays === 0
        ? `"${nearest.title}" is due today`
        : `Focus: "${nearest.title}" (${nearestDays} day${nearestDays === 1 ? '' : 's'} left)`,
    body: `${pace.percent}% done (${nearest.current_progress}/${nearest.target_value} ${nearest.unit}).`
      + (pace.status === 'behind' || pace.status === 'overdue'
        ? ` You need about ${Math.ceil(pace.perDayNeeded)} ${nearest.unit} a day from here — doable if you start today.`
        : ' Your pace covers the deadline. Keep the daily step small and steady.')
      + (nearest.personal_reward ? ` Finishing earns you: ${nearest.personal_reward}.` : ''),
    goalId: nearest.id,
  });

  const behind = active.filter((g) => goalPace(g, todayIso).status === 'behind'
    || goalPace(g, todayIso).status === 'overdue');
  if (behind.length > 1) {
    insights.push({
      kind: 'pace',
      title: `${behind.length} goals are behind pace`,
      body: `That usually means too many at once, not too little effort. Pause the least important one (${behind[behind.length - 1].title}) and give the rest your full attention this week.`,
    });
  }

  if ((profile?.current_streak ?? 0) > 0 && profile?.last_activity_date !== todayIso) {
    insights.push({
      kind: 'streak',
      title: `Protect your ${profile?.current_streak}-day streak`,
      body: `Log any real progress today — even 1 ${nearest.unit} on "${nearest.title}" — and the streak survives.`,
      goalId: nearest.id,
    });
  } else if ((profile?.current_streak ?? 0) >= 3) {
    insights.push({
      kind: 'encouragement',
      title: `${profile?.current_streak} days in a row`,
      body: `That streak is evidence, not luck. ${nearest.personal_reward
        ? `"${nearest.personal_reward}" is getting closer every day you show up.`
        : 'Keep showing up and the level takes care of itself.'}`,
    });
  }

  const completed = goals.filter((g) => g.status === 'completed').length;
  if (completed > 0 && insights.length < 3) {
    insights.push({
      kind: 'encouragement',
      title: `${completed} goal${completed === 1 ? '' : 's'} already finished`,
      body: `You have proof you can finish what you start. Apply the same daily step to "${nearest.title}".`,
      goalId: nearest.id,
    });
  }
  return insights;
}

export interface WeeklyPlanItem { day: string; focus: string; goalId: string }

// A simple, honest weekly plan: spread each active goal's remaining work
// across the days left, nearest deadline first.
export function weeklyPlan(goals: Goal[], todayIso = isoDate(new Date())): WeeklyPlanItem[] {
  const active = goals.filter((g) => g.status === 'active')
    .sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 3);
  const plan: WeeklyPlanItem[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(todayIso, i);
    const label = i === 0 ? 'Today' : new Date(date + 'T00:00:00')
      .toLocaleDateString(undefined, { weekday: 'short' });
    const due = active.filter((g) => g.deadline >= date);
    if (due.length === 0) {
      plan.push({ day: label, focus: 'Rest or review — nothing scheduled.', goalId: '' });
    } else {
      const parts = due.map((g) => {
        const pace = goalPace(g, todayIso);
        return `${Math.max(1, Math.ceil(pace.perDayNeeded))} ${g.unit} · ${g.title}`;
      });
      plan.push({ day: label, focus: parts.join('  +  '), goalId: due[0].id });
    }
  }
  return plan;
}

// Realistic starter goals by category. One tap creates the goal (the user
// can edit it afterwards like any other goal).
export interface GoalTemplate {
  key: string; title: string; category: string;
  input: (todayIso: string) => GoalInput;
}

function input(
  title: string, category: string, days: number,
  difficulty: GoalInput['difficulty'], target: number, unit: string, reward: string,
): (todayIso: string) => GoalInput {
  return (todayIso) => ({
    title, description: null, category,
    duration_type: days <= 1 ? 'daily' : days <= 7 ? 'weekly' : days <= 31 ? 'monthly' : 'custom',
    start_date: todayIso, deadline: addDays(todayIso, days - 1),
    difficulty, target_value: target, unit, personal_reward: reward,
  });
}

export const GOAL_TEMPLATES: GoalTemplate[] = [
  { key: 'read_7', title: 'Read 10 pages a day for a week', category: 'Reading', input: input('Read 10 pages a day', 'Reading', 7, 'easy', 70, 'pages', 'Buy a new book') },
  { key: 'move_14', title: 'Move 30 minutes a day for 2 weeks', category: 'Fitness', input: input('Move 30 minutes a day', 'Fitness', 14, 'medium', 420, 'minutes', 'New training shoes') },
  { key: 'study_30', title: 'Study 1 hour a day for a month', category: 'Education', input: input('Study 1 hour a day', 'Education', 30, 'medium', 30, 'hours', 'A favourite meal out') },
  { key: 'save_30', title: 'Save a fixed amount weekly for a month', category: 'Financial growth', input: input('Save every week', 'Financial growth', 30, 'medium', 4, 'deposits', 'Something small you have wanted') },
  { key: 'skill_21', title: 'Practise a skill 30 minutes a day', category: 'Skills', input: input('Practise 30 minutes a day', 'Skills', 21, 'medium', 630, 'minutes', 'New gear for the skill') },
  { key: 'focus_7', title: 'One phone-free focused hour a day', category: 'Personal discipline', input: input('One focused hour a day', 'Personal discipline', 7, 'hard', 7, 'hours', 'A guilt-free evening') },
];

// Break a large goal into 3 smaller milestones the user can accept as
// separate goals (each a third of the target, spread over the time left).
export function breakDownGoal(goal: Goal, todayIso = isoDate(new Date())): GoalInput[] {
  const remaining = Math.max(1, goal.target_value - goal.current_progress);
  const daysLeft = Math.max(3, daysUntil(goal.deadline, todayIso) + 1);
  const third = Math.max(1, Math.round(remaining / 3));
  return [1, 2, 3].map((n) => ({
    title: `${goal.title} — milestone ${n} of 3`,
    description: `Part of "${goal.title}".`,
    category: goal.category,
    duration_type: 'custom' as const,
    start_date: todayIso,
    deadline: addDays(todayIso, Math.min(daysLeft - 1, Math.ceil((daysLeft / 3) * n) - 1)),
    difficulty: goal.difficulty,
    target_value: n === 3 ? Math.max(1, remaining - third * 2) : third,
    unit: goal.unit,
    personal_reward: n === 3 ? goal.personal_reward : null,
  }));
}
