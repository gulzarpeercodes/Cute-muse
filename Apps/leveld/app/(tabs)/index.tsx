import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { listGoals } from '../../src/services/goals';
import { weekTeaser } from '../../src/services/analytics';
import { levelFromXp } from '../../src/lib/xp';
import { isoDate, motivationForToday } from '../../src/constants';
import { GoalCard, goalPercent } from '../../src/components/GoalCard';
import { Button, EmptyState, ErrorText, ProgressBar, Subtitle, Title } from '../../src/components/ui';
import { radius, spacing, useColors } from '../../src/theme';
import type { Goal } from '../../src/types';

export default function Dashboard() {
  const c = useColors();
  const router = useRouter();
  const { session, profile, refreshProfile } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [teaser, setTeaser] = useState<{ xpThisWeek: number; activeDaysThisWeek: number } | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setError(null);
    try {
      await refreshProfile();
      setGoals(await listGoals(session.user.id));
      weekTeaser(session.user.id).then(setTeaser).catch(() => setTeaser(null));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your goals.');
    } finally { setLoading(false); }
  }, [session, refreshProfile]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const level = levelFromXp(profile?.total_xp ?? 0);
  const today = isoDate(new Date());
  const active = goals.filter((g) => g.status === 'active');
  const todaysGoals = active.filter((g) => g.deadline <= today || g.duration_type === 'daily');
  const upcoming = active.filter((g) => !todaysGoals.includes(g)).slice(0, 3);
  const dailyPercent = active.length === 0
    ? 0
    : Math.round(active.reduce((sum, g) => sum + goalPercent(g), 0) / active.length);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <ScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, gap: spacing.md }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <View>
        <Subtitle>{greeting}{profile?.username ? `, ${profile.username}` : ''}</Subtitle>
        <Title>Level {level.level} · {level.title}</Title>
      </View>

      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <View style={styles.row}>
          <Text style={{ color: c.text, fontWeight: '700' }}>{profile?.total_xp ?? 0} XP total</Text>
          <Text style={{ color: c.muted }}>
            {level.xpNeededForNext - level.xpIntoLevel} XP to Level {level.level + 1}
          </Text>
        </View>
        <ProgressBar percent={level.progressPercent} />
        <View style={styles.row}>
          <Text style={{ color: c.muted }}>Daily progress: {dailyPercent}%</Text>
          <Text style={{ color: c.muted }}>
            Streak: {profile?.current_streak ?? 0} day{(profile?.current_streak ?? 0) === 1 ? '' : 's'}
            {' '}(best {profile?.longest_streak ?? 0})
          </Text>
        </View>
        {(profile?.current_streak ?? 0) > 0 && profile?.last_activity_date !== today ? (
          <Text style={{ color: c.danger, fontWeight: '600' }}>
            Your {profile?.current_streak}-day streak is at risk — log some progress today to protect it.
          </Text>
        ) : null}
      </View>

      <View style={[styles.card, { backgroundColor: c.accent, borderColor: c.accent }]}>
        <Text style={{ color: c.onAccent, fontSize: 16, fontWeight: '600', lineHeight: 22 }}>
          {motivationForToday()}
        </Text>
      </View>

      {teaser ? (
        <Pressable
          onPress={() => router.push('/(tabs)/progress')}
          style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}
        >
          <View style={styles.row}>
            <Text style={{ color: c.text, fontWeight: '700' }}>This week</Text>
            <Text style={{ color: c.muted }}>View analytics →</Text>
          </View>
          <Text style={{ color: c.muted }}>
            {teaser.xpThisWeek} XP earned · {teaser.activeDaysThisWeek} active day{teaser.activeDaysThisWeek === 1 ? '' : 's'}
          </Text>
        </Pressable>
      ) : null}

      <ErrorText message={error} />
      {loading && goals.length === 0 ? <ActivityIndicator color={c.text} /> : null}

      <Text style={[styles.heading, { color: c.text }]}>Today&apos;s goals</Text>
      {todaysGoals.length === 0 && !loading
        ? <EmptyState title="Nothing due today" body="Create a daily goal and start earning XP." />
        : todaysGoals.map((g) => <GoalCard key={g.id} goal={g} />)}

      {upcoming.length > 0 ? (
        <>
          <Text style={[styles.heading, { color: c.text }]}>Upcoming</Text>
          {upcoming.map((g) => <GoalCard key={g.id} goal={g} />)}
        </>
      ) : null}

      <Pressable
        onPress={() => router.push('/coach')}
        style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}
      >
        <View style={styles.row}>
          <Text style={{ color: c.text, fontWeight: '700' }}>LEVELD Coach</Text>
          <Text style={{ color: c.muted }}>Your next step →</Text>
        </View>
        <Text style={{ color: c.muted }}>
          A plan for your week, from your real goals and pace.
        </Text>
      </Pressable>
      <Pressable
        onPress={() => router.push('/challenges')}
        style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}
      >
        <View style={styles.row}>
          <Text style={{ color: c.text, fontWeight: '700' }}>Challenges & Boss Battles</Text>
          <Text style={{ color: c.muted }}>Check in →</Text>
        </View>
        <Text style={{ color: c.muted }}>
          7-day reading, 30-day fitness, or face a boss.
        </Text>
      </Pressable>
      <Button label="+ New goal" onPress={() => router.push('/(tabs)/create')} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  heading: { fontSize: 20, fontWeight: '800', marginTop: spacing.sm },
});
