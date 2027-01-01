import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { listGoals, listProgress, listXpEvents } from '../../src/services/goals';
import { levelFromXp } from '../../src/lib/xp';
import { EmptyState, ErrorText, ProgressBar, Screen, Subtitle, Title } from '../../src/components/ui';
import { radius, spacing, useColors } from '../../src/theme';
import type { Goal, GoalProgress, XpEvent } from '../../src/types';

// Progress: real numbers from your own data only. Attributes and
// achievements live on Profile; deeper reports arrive in Phase 3.
export default function Progress() {
  const c = useColors();
  const { session, profile } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [progress, setProgress] = useState<GoalProgress[]>([]);
  const [xpEvents, setXpEvents] = useState<XpEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (!session) return;
    Promise.all([listGoals(session.user.id), listProgress(session.user.id), listXpEvents(session.user.id)])
      .then(([g, p, x]) => { setGoals(g); setProgress(p); setXpEvents(x); })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load progress.'))
      .finally(() => setLoading(false));
  }, [session]));

  const level = levelFromXp(profile?.total_xp ?? 0);
  const completed = goals.filter((g) => g.status === 'completed').length;
  const completionPercent = goals.length === 0 ? 0 : Math.round((completed / goals.length) * 100);

  // Activity in the last 7 days, counted from real progress entries.
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() - (6 - i));
    const count = progress.filter((p) => {
      const d = new Date(p.created_at); d.setHours(0, 0, 0, 0);
      return d.getTime() === day.getTime();
    }).length;
    return { label: 'SMTWTFS'[day.getDay()], count };
  });
  const maxCount = Math.max(1, ...last7.map((d) => d.count));

  const stats: [string, string][] = [
    ['Level', String(level.level)],
    ['Total XP', String(profile?.total_xp ?? 0)],
    ['Goals completed', `${completed} / ${goals.length}`],
    ['Completion rate', `${completionPercent}%`],
    ['Current streak', `${profile?.current_streak ?? 0} days`],
    ['Longest streak', `${profile?.longest_streak ?? 0} days`],
  ];

  return (
    <Screen>
      <Title>Progress</Title>
      <ErrorText message={error} />
      {loading ? <ActivityIndicator color={c.text} /> : null}

      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={{ color: c.text, fontWeight: '700' }}>
          Level {level.level} · {level.title} — {level.xpNeededForNext - level.xpIntoLevel} XP to next level
        </Text>
        <ProgressBar percent={level.progressPercent} />
      </View>

      <View style={styles.grid}>
        {stats.map(([label, value]) => (
          <View key={label} style={[styles.stat, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Text style={{ color: c.text, fontSize: 22, fontWeight: '800' }}>{value}</Text>
            <Text style={{ color: c.muted, fontSize: 12 }}>{label}</Text>
          </View>
        ))}
      </View>

      <Text style={[styles.heading, { color: c.text }]}>Last 7 days</Text>
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <View style={styles.bars}>
          {last7.map((d, i) => (
            <View key={i} style={styles.barColumn}>
              <View style={[styles.bar, { backgroundColor: c.accent, height: 8 + (d.count / maxCount) * 64 }]} />
              <Text style={{ color: c.muted, fontSize: 11 }}>{d.label}</Text>
            </View>
          ))}
        </View>
        <Subtitle>Each bar is progress you logged that day.</Subtitle>
      </View>

      <Text style={[styles.heading, { color: c.text }]}>XP history</Text>
      {xpEvents.length === 0 && !loading
        ? <EmptyState title="No XP yet" body="Complete your first goal to earn XP." />
        : xpEvents.map((e) => (
          <View key={e.id} style={[styles.row, { borderBottomColor: c.border }]}>
            <Text style={{ color: c.text }}>{e.reason === 'goal_completed' ? 'Goal completed' : e.reason}</Text>
            <Text style={{ color: c.muted }}>
              +{e.amount} XP · {new Date(e.created_at).toLocaleDateString()}
            </Text>
          </View>
        ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, width: '48%', gap: 2 },
  heading: { fontSize: 20, fontWeight: '800', marginTop: spacing.sm },
  bars: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', height: 96 },
  barColumn: { alignItems: 'center', gap: 6, flex: 1 },
  bar: { width: 18, borderRadius: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm, borderBottomWidth: 1 },
});
