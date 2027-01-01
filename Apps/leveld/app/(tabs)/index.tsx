import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Pressable, RefreshControl, ScrollView,
  StyleSheet, Text, View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { completeGoal, listGoals, logProgress } from '../../src/services/goals';
import { cooldownRemainingMs, cooldownShortText, lastTapTimes } from '../../src/services/progressCooldown';
import { isoDate } from '../../src/constants';
import {
  Button, EmptyState, ErrorText, ProgressBar, SectionHeading, Subtitle, Title,
} from '../../src/components/ui';
import { radius, spacing, useColors } from '../../src/theme';
import type { Goal } from '../../src/types';

// Home is only about goals: greeting, today's progress, today's
// checklist, and a way to create a goal. Level/XP, streak and the daily
// motivation line live in Profile; upcoming goals live in the Goals tab.
export default function Dashboard() {
  const c = useColors();
  const router = useRouter();
  const { session, profile, refreshProfile } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lastTaps, setLastTaps] = useState<Map<string, number>>(new Map());
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const toastAnim = useRef(new Animated.Value(0)).current;

  const load = useCallback(async () => {
    if (!session) return;
    setError(null);
    try {
      await refreshProfile();
      const [loadedGoals, taps] = await Promise.all([
        listGoals(session.user.id), lastTapTimes(session.user.id),
      ]);
      setGoals(loadedGoals);
      setLastTaps(taps);
      setNow(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your goals.');
    } finally { setLoading(false); }
  }, [session, refreshProfile]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Keep the "Wait X min" countdown fresh while Home is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!toast) return;
    toastAnim.setValue(0);
    Animated.sequence([
      Animated.timing(toastAnim, { toValue: 1, duration: 250, useNativeDriver: true }),
      Animated.delay(2600),
      Animated.timing(toastAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start(() => setToast(null));
  }, [toast, toastAnim]);

  const today = isoDate(new Date());
  const completedToday = (g: Goal) =>
    g.status === 'completed' && g.completed_at != null
    && isoDate(new Date(g.completed_at)) === today;
  // Today's list: active goals due today or overdue, plus daily goals,
  // plus anything already completed today (so the tick stays visible).
  const todaysGoals = goals.filter((g) =>
    completedToday(g)
    || (g.status === 'active' && (g.deadline <= today || g.duration_type === 'daily')));
  const doneCount = todaysGoals.filter((g) => g.status === 'completed').length;
  const todayPercent = todaysGoals.length === 0
    ? 0 : Math.round((doneCount / todaysGoals.length) * 100);
  const hasAnyGoals = goals.length > 0;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const name = profile?.display_name?.trim() || profile?.username;

  // One tap on the circle: log one step, or finish the goal (with XP)
  // when that step reaches the target.
  async function onTick(goal: Goal) {
    // One-hour gap between taps on the same goal, so a mis-tap can't
    // add an extra one straight away.
    if (!profile || goal.status !== 'active' || busyId
      || cooldownRemainingMs(lastTaps.get(goal.id)) > 0) return;
    setBusyId(goal.id); setError(null);
    try {
      if (goal.current_progress + 1 >= goal.target_value) {
        const result = await completeGoal(profile, goal);
        setToast(result.leveledUp
          ? `Level up! You are now Level ${result.levelAfter} · ${result.newLevelTitle}  (+${result.xpEarned} XP)`
          : `Done. +${result.xpEarned} XP`);
      } else {
        await logProgress(profile, goal, 1);
        setToast(`Nice — that's ${goal.current_progress + 1} of ${goal.target_value} ${goal.unit}.`);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update that goal.');
    } finally { setBusyId(null); }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      >
        <View>
          <Title>{greeting}{name ? `, ${name}` : ''}</Title>
          <Subtitle>Here is your day, one step at a time.</Subtitle>
        </View>

        <ErrorText message={error} />
        {loading && goals.length === 0 ? <ActivityIndicator color={c.text} /> : null}

        {!loading && !hasAnyGoals ? (
          <EmptyState
            title="You haven't created any goals yet."
            body="Start small. One simple goal for today is enough."
            actionLabel="Create your first goal"
            onAction={() => router.push('/(tabs)/create')}
          />
        ) : (
          <>
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <View style={styles.row}>
                <Text style={[styles.cardTitle, { color: c.text }]}>Today&apos;s progress</Text>
                <Text style={{ color: c.muted }}>
                  {doneCount} of {todaysGoals.length} done
                </Text>
              </View>
              <ProgressBar percent={todayPercent} />
            </View>

            <SectionHeading>Today&apos;s goals</SectionHeading>
            <Subtitle>Tap the circle when you&apos;ve done some of a goal — one workout, one chapter, one page. Then that goal waits an hour before the next tap.</Subtitle>
            {todaysGoals.length === 0 && !loading ? (
              <EmptyState
                title="Nothing due today"
                body="Enjoy the calm, or add one small goal for today."
                actionLabel="Create a goal"
                onAction={() => router.push('/(tabs)/create')}
              />
            ) : todaysGoals.map((g) => {
              const done = g.status === 'completed';
              const waitMs = done ? 0 : cooldownRemainingMs(lastTaps.get(g.id), now);
              const tapped = waitMs > 0;
              return (
                <View
                  key={g.id}
                  style={[styles.taskRow, { backgroundColor: c.surface, borderColor: c.border }]}
                >
                  <Pressable
                    onPress={() => onTick(g)}
                    disabled={done || tapped || busyId === g.id}
                    accessibilityRole="button"
                    accessibilityLabel={done ? `${g.title} completed` : tapped ? `${g.title}: ${cooldownShortText(waitMs)}` : `I did some of ${g.title} today`}
                    style={[styles.tick, {
                      borderColor: done || tapped ? c.accent : c.muted,
                      backgroundColor: done ? c.accent : tapped ? c.accentSoft : 'transparent',
                      opacity: tapped ? 0.55 : 1,
                    }]}
                  >
                    {busyId === g.id
                      ? <ActivityIndicator size="small" color={c.text} />
                      : done || tapped
                        ? <Text style={{ color: c.onAccent, fontWeight: '800' }}>✓</Text>
                        : null}
                  </Pressable>
                  <Pressable
                    style={{ flex: 1, minWidth: 0 }}
                    onPress={() => router.push({ pathname: '/goal/[id]', params: { id: g.id } })}
                  >
                    <Text
                      numberOfLines={2}
                      style={[styles.taskTitle, {
                        color: done ? c.muted : c.text,
                        textDecorationLine: done ? 'line-through' : 'none',
                      }]}
                    >
                      {g.title}
                    </Text>
                    <Text style={{ color: c.muted, fontSize: 12 }}>
                      {g.category}
                      {!done && g.target_value > 1
                        ? ` · ${g.current_progress} / ${g.target_value} ${g.unit}`
                        : ''}
                      {!done && g.deadline < today ? ' · overdue' : ''}
                    </Text>
                    {tapped ? (
                      <Text style={{ color: c.muted, fontSize: 12 }}>
                        {cooldownShortText(waitMs)} — one tap per hour, so a mis-tap can&apos;t add extra
                      </Text>
                    ) : null}
                  </Pressable>
                </View>
              );
            })}
          </>
        )}

        {hasAnyGoals ? (
          <Button
            label="Create a goal"
            variant="ghost"
            onPress={() => router.push('/(tabs)/create')}
          />
        ) : null}
      </ScrollView>

      {toast ? (
        <Animated.View
          style={[styles.toast, {
            backgroundColor: c.accent,
            opacity: toastAnim,
            transform: [{
              translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }),
            }],
          }]}
        >
          <Text style={{ color: c.onAccent, fontWeight: '700', textAlign: 'center' }}>{toast}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg, paddingTop: spacing.xl, gap: spacing.md,
    width: '100%', maxWidth: 640, alignSelf: 'center', paddingBottom: spacing.xl,
  },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  cardTitle: { fontSize: 16, fontWeight: '700', flexShrink: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  taskRow: {
    borderWidth: 1, borderRadius: radius.md, padding: spacing.md,
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
  },
  tick: {
    width: 32, height: 32, borderRadius: 16, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  taskTitle: { fontSize: 16, fontWeight: '600' },
  toast: {
    position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.lg,
    borderRadius: radius.md, padding: spacing.md, alignSelf: 'center', maxWidth: 560,
  },
});
