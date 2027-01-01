import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Goal } from '../types';
import { radius, spacing, useColors } from '../theme';
import { ProgressBar } from './ui';

export function goalPercent(goal: Goal): number {
  if (goal.status === 'completed') return 100;
  if (goal.target_value <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((goal.current_progress / goal.target_value) * 100)));
}

export function daysLeft(goal: Goal): number {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const deadline = new Date(goal.deadline + 'T00:00:00');
  return Math.round((deadline.getTime() - today.getTime()) / 86400000);
}

export function GoalCard({ goal }: { goal: Goal }) {
  const c = useColors();
  const router = useRouter();
  const percent = goalPercent(goal);
  const left = daysLeft(goal);
  const deadlineText =
    goal.status === 'completed' ? 'Completed'
    : goal.status === 'paused' ? 'Paused'
    : left < 0 ? `${-left} day${left === -1 ? '' : 's'} overdue`
    : left === 0 ? 'Due today'
    : `${left} day${left === 1 ? '' : 's'} left`;

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/goal/[id]', params: { id: goal.id } })}
      style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      <View style={styles.row}>
        <Text style={[styles.category, { color: c.muted }]}>{goal.category.toUpperCase()}</Text>
        <Text style={[styles.xp, { color: c.text }]}>{goal.xp_reward} XP</Text>
      </View>
      <Text style={[styles.title, { color: c.text }]}>{goal.title}</Text>
      <ProgressBar percent={percent} />
      <View style={styles.row}>
        <Text style={{ color: c.muted, fontSize: 13 }}>
          {goal.current_progress} / {goal.target_value} {goal.unit} · {percent}%
        </Text>
        <Text style={{ color: left < 0 && goal.status === 'active' ? c.danger : c.muted, fontSize: 13 }}>
          {deadlineText}
        </Text>
      </View>
      {goal.personal_reward ? (
        <Text style={{ color: c.muted, fontSize: 13 }}>Reward: {goal.personal_reward}</Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, marginBottom: spacing.md },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  category: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2 },
  xp: { fontSize: 13, fontWeight: '800' },
  title: { fontSize: 18, fontWeight: '700', flexShrink: 1 },
});
