import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../src/providers/AuthProvider';
import { createGoal, listGoals } from '../src/services/goals';
import {
  GOAL_TEMPLATES, breakDownGoal, coachInsights, weeklyPlan,
} from '../src/services/coach';
import { isoDate } from '../src/constants';
import {
  BackButton, Button, EmptyState, ErrorText, Screen, Subtitle, Title,
} from '../src/components/ui';
import { radius, spacing, useColors } from '../src/theme';
import type { Goal } from '../src/types';

export default function Coach() {
  const c = useColors();
  const router = useRouter();
  const { session, profile } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const today = isoDate(new Date());

  const load = useCallback(async () => {
    if (!session) return;
    setError(null);
    try { setGoals(await listGoals(session.user.id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load your goals.'); }
    finally { setLoading(false); }
  }, [session]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const insights = coachInsights(profile, goals, today);
  const plan = weeklyPlan(goals, today);
  const active = goals.filter((g) => g.status === 'active');
  const biggest = [...active].sort(
    (a, b) => (b.target_value - b.current_progress) - (a.target_value - a.current_progress),
  )[0];

  async function createFrom(key: string, make: () => ReturnType<typeof breakDownGoal>) {
    if (!session) return;
    setBusy(key); setError(null); setNotice(null);
    try {
      for (const input of make()) await createGoal(session.user.id, input);
      setNotice('Added to your goals. You can edit them any time.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create that goal.');
    } finally { setBusy(null); }
  }

  return (
    <Screen>
      <BackButton label="Back" fallback="/(tabs)/goals" />
      <Subtitle>LEVELD COACH</Subtitle>
      <Title>Your next step</Title>
      <Subtitle>
        Guidance from your real goals, pace and streak — no generic quotes,
        and no external AI service. It updates as your data changes.
      </Subtitle>
      <ErrorText message={error} />
      {notice ? <Subtitle>{notice}</Subtitle> : null}
      {loading ? <ActivityIndicator color={c.text} /> : null}

      {insights.map((insight, i) => (
        <View key={i} style={[styles.card, {
          backgroundColor: i === 0 ? c.accent : c.surface,
          borderColor: i === 0 ? c.accent : c.border,
        }]}>
          <Text style={{
            color: i === 0 ? c.onAccent : c.text, fontWeight: '800', fontSize: 17,
          }}>
            {insight.title}
          </Text>
          <Text style={{ color: i === 0 ? c.onAccent : c.muted, lineHeight: 21 }}>
            {insight.body}
          </Text>
          {insight.goalId ? (
            <Button
              label="Open goal" variant="ghost"
              onPress={() => router.push({ pathname: '/goal/[id]', params: { id: insight.goalId as string } })}
            />
          ) : null}
        </View>
      ))}

      {active.length > 0 ? (
        <>
          <Text style={[styles.heading, { color: c.text }]}>Your week, planned</Text>
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            {plan.map((item) => (
              <View key={item.day} style={styles.planRow}>
                <Text style={{ color: c.text, fontWeight: '700', width: 64 }}>{item.day}</Text>
                <Text style={{ color: c.muted, flex: 1 }}>{item.focus}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}

      {biggest && biggest.target_value - biggest.current_progress > 3 ? (
        <>
          <Text style={[styles.heading, { color: c.text }]}>Break down a big goal</Text>
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Text style={{ color: c.text, fontWeight: '700' }}>{biggest.title}</Text>
            <Text style={{ color: c.muted }}>
              {biggest.target_value - biggest.current_progress} {biggest.unit} to go by{' '}
              {biggest.deadline}. Split it into 3 milestones, each with its own
              deadline, so progress feels closer.
            </Text>
            {breakDownGoal(biggest, today).map((m) => (
              <Text key={m.title} style={{ color: c.muted }}>
                · {m.target_value} {m.unit} by {m.deadline}
              </Text>
            ))}
            <Button
              label="Add these 3 milestones"
              loading={busy === 'breakdown'}
              onPress={() => createFrom('breakdown', () => breakDownGoal(biggest, today))}
            />
          </View>
        </>
      ) : null}

      <Text style={[styles.heading, { color: c.text }]}>Realistic goals, one tap</Text>
      {GOAL_TEMPLATES.map((t) => (
        <View key={t.key} style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={{ color: c.text, fontWeight: '700' }}>{t.title}</Text>
          <Text style={{ color: c.muted }}>
            {t.category} · reward: {t.input(today).personal_reward}
          </Text>
          <Button
            label="Start this goal" variant="ghost"
            loading={busy === t.key}
            onPress={() => createFrom(t.key, () => [t.input(today)])}
          />
        </View>
      ))}

      {!loading && goals.length === 0 ? (
        <EmptyState
          title="No goals yet"
          body="Start one template above, or create your own from the Create tab."
        />
      ) : null}
      <Button label="Challenges & Boss Battles" onPress={() => router.push('/challenges')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  heading: { fontSize: 20, fontWeight: '800', marginTop: spacing.sm },
  planRow: { flexDirection: 'row', gap: spacing.sm },
});
