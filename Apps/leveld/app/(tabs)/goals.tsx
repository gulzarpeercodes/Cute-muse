import React, { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { listGoals } from '../../src/services/goals';
import { GoalCard } from '../../src/components/GoalCard';
import { Button, Chip, EmptyState, ErrorText, Screen, Title } from '../../src/components/ui';
import { spacing, useColors } from '../../src/theme';
import type { Goal, GoalStatus } from '../../src/types';

const FILTERS: { value: GoalStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
];

export default function Goals() {
  const c = useColors();
  const router = useRouter();
  const { session } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [filter, setFilter] = useState<GoalStatus | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (!session) return;
    listGoals(session.user.id)
      .then(setGoals)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load goals.'))
      .finally(() => setLoading(false));
  }, [session]));

  const shown = filter === 'all' ? goals : goals.filter((g) => g.status === filter);

  return (
    <Screen>
      <Title>Goals</Title>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} />
        ))}
      </View>
      <ErrorText message={error} />
      {loading ? <ActivityIndicator color={c.text} /> : null}
      {!loading && shown.length === 0
        ? <EmptyState title="No goals here yet" body="Tap New goal to set your first one." />
        : shown.map((g) => <GoalCard key={g.id} goal={g} />)}
      <Button label="+ New goal" onPress={() => router.push('/(tabs)/create')} />
    </Screen>
  );
}
