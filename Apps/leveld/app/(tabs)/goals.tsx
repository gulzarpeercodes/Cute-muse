import React, { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { listGoals } from '../../src/services/goals';
import { GoalCard } from '../../src/components/GoalCard';
import {
  Button, Chip, EmptyState, ErrorText, MenuRow, Screen, SectionHeading, Subtitle, Title,
} from '../../src/components/ui';
import { spacing, useColors } from '../../src/theme';
import type { DurationType, Goal, GoalStatus } from '../../src/types';

const FILTERS: { value: GoalStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
];

const SECTIONS: { value: DurationType; label: string }[] = [
  { value: 'daily', label: 'Daily goals' },
  { value: 'weekly', label: 'Weekly goals' },
  { value: 'monthly', label: 'Monthly goals' },
  { value: 'yearly', label: 'Yearly goals' },
  { value: 'custom', label: 'Custom goals' },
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
      <Subtitle>Everything you are working toward, grouped by how long it takes.</Subtitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} />
        ))}
      </View>
      <ErrorText message={error} />
      {loading ? <ActivityIndicator color={c.text} /> : null}
      {!loading && goals.length === 0 ? (
        <EmptyState
          title="You haven't created any goals yet."
          body="A goal is one thing you want to finish, like reading 20 pages this week."
          actionLabel="Create your first goal"
          onAction={() => router.push('/(tabs)/create')}
        />
      ) : !loading && shown.length === 0 ? (
        <EmptyState
          title="Nothing here yet"
          body={filter === 'completed'
            ? 'Finished goals will appear here. Complete one to see it.'
            : 'No goals with this status right now.'}
          actionLabel="Create a goal"
          onAction={() => router.push('/(tabs)/create')}
        />
      ) : (
        SECTIONS.map((section) => {
          const inSection = shown.filter((g) => g.duration_type === section.value);
          if (inSection.length === 0) return null;
          return (
            <View key={section.value} style={{ gap: spacing.sm }}>
              <SectionHeading>{section.label}</SectionHeading>
              {inSection.map((g) => <GoalCard key={g.id} goal={g} />)}
            </View>
          );
        })
      )}
      <Button label="+ New goal" onPress={() => router.push('/(tabs)/create')} />
      <MenuRow
        title="Challenges & Boss Battles"
        subtitle="7-day reading, 30-day fitness, or face a boss"
        onPress={() => router.push('/challenges')}
      />
      <MenuRow
        title="LEVELD Coach"
        subtitle="Simple next steps from your real goals"
        onPress={() => router.push('/coach')}
      />
    </Screen>
  );
}
