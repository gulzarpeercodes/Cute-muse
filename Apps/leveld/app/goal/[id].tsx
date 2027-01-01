import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import {
  completeGoal, deleteGoal, getGoal, logProgress, setGoalStatus,
} from '../../src/services/goals';
import { daysLeft, goalPercent } from '../../src/components/GoalCard';
import { ATTRIBUTE_LABELS } from '../../src/lib/attributes';
import { claimReward } from '../../src/services/progression';
import {
  cooldownRemainingMs, cooldownWaitText, lastTapTimes,
} from '../../src/services/progressCooldown';
import {
  BackButton, Button, EmptyState, ErrorText, ProgressBar, Screen, Subtitle, TextField, Title,
} from '../../src/components/ui';
import { radius, spacing, useColors } from '../../src/theme';
import type { Goal } from '../../src/types';

export default function GoalDetail() {
  const c = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile, refreshProfile } = useAuth();
  const [goal, setGoal] = useState<Goal | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<string | null>(null);
  const [lastTapAt, setLastTapAt] = useState<number | undefined>(undefined);
  const [now, setNow] = useState(Date.now());
  const celebrationAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!celebration) return;
    celebrationAnim.setValue(0);
    Animated.spring(celebrationAnim, {
      toValue: 1, friction: 6, tension: 80, useNativeDriver: true,
    }).start();
  }, [celebration, celebrationAnim]);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setGoal(await getGoal(id));
      if (profile) {
        const taps = await lastTapTimes(profile.id);
        setLastTapAt(taps.get(id));
        setNow(Date.now());
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this goal.');
    } finally { setLoading(false); }
  }, [id, profile]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Keep the "You can tap again in X minutes" countdown fresh.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(timer);
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally {
      setBusy(false);
      if (profile && id) {
        const taps = await lastTapTimes(profile.id).catch(() => null);
        if (taps) { setLastTapAt(taps.get(id)); setNow(Date.now()); }
      }
    }
  }

  if (loading) {
    return <Screen><ActivityIndicator color={c.text} /></Screen>;
  }
  if (!goal) {
    return (
      <Screen>
        <BackButton label="Back to goals" fallback="/(tabs)/goals" />
        <EmptyState title="Goal not found" body="It may have been deleted." />
        <Button label="Back to goals" onPress={() => router.replace('/(tabs)/goals')} />
      </Screen>
    );
  }

  const percent = goalPercent(goal);
  const left = daysLeft(goal);
  const isActive = goal.status === 'active';

  const waitMs = cooldownRemainingMs(lastTapAt, now);
  const coolingDown = isActive && waitMs > 0;

  return (
    <Screen>
      <BackButton label="Back" fallback="/(tabs)/goals" />
      <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2 }}>
        {goal.category.toUpperCase()} · {goal.duration_type.toUpperCase()} · {goal.difficulty.toUpperCase()}
      </Text>
      <Title>{goal.title}</Title>
      {goal.description ? <Subtitle>{goal.description}</Subtitle> : null}

      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <ProgressBar percent={percent} />
        <Text style={{ color: c.text, fontWeight: '700' }}>
          {goal.current_progress} / {goal.target_value} {goal.unit} · {percent}%
        </Text>
        <Text style={{ color: left < 0 && isActive ? c.danger : c.muted }}>
          {goal.status === 'completed'
            ? goal.reward_claimed_at ? 'Completed. Reward claimed.' : 'Completed. Reward unlocked.'
            : goal.status === 'paused'
              ? 'Paused'
              : left < 0 ? `${-left} days overdue (deadline ${goal.deadline})`
              : left === 0 ? 'Due today'
              : `${left} days left (deadline ${goal.deadline})`}
        </Text>
        <Text style={{ color: c.muted }}>XP reward: {goal.xp_reward} XP</Text>
        {goal.personal_reward
          ? <Text style={{ color: c.muted }}>Your reward: {goal.personal_reward}</Text>
          : null}
      </View>

      <ErrorText message={error} />
      {celebration ? (
        <Animated.View style={[styles.card, {
          backgroundColor: c.accent, borderColor: c.accent,
          opacity: celebrationAnim,
          transform: [{ scale: celebrationAnim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
        }]}>
          <Text style={{ color: c.onAccent, fontSize: 17, fontWeight: '800', lineHeight: 24 }}>{celebration}</Text>
        </Animated.View>
      ) : null}

      {isActive ? (
        <>
          <Text style={[styles.heading, { color: c.text }]}>Did you do some today?</Text>
          <Subtitle>
            Tap +1 each time you do one — for example one workout, one chapter,
            one page. After a tap, this goal waits an hour before the next one,
            so a mis-tap can&apos;t add extra.
          </Subtitle>
          {coolingDown ? (
            <Text style={{ color: c.muted, fontWeight: '700' }}>
              {cooldownWaitText(waitMs)}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {[1, 5, 10].map((amount) => (
              <View key={amount} style={{ flex: 1 }}>
                <Button
                  label={coolingDown ? `Wait ${Math.ceil(waitMs / 60000)} min` : `+${amount} done`}
                  variant="ghost"
                  disabled={coolingDown}
                  loading={busy}
                  onPress={() => run(async () => {
                    if (!profile) throw new Error('Profile not loaded yet.');
                    setGoal(await logProgress(profile, goal, amount));
                    await refreshProfile();
                  })}
                />
              </View>
            ))}
          </View>
          <TextField
            label={`How many did you do? (${goal.unit})`}
            value={customAmount}
            onChangeText={setCustomAmount}
            keyboardType="numeric"
            placeholder="e.g. 3"
          />
          <Button
            label={coolingDown ? `Wait ${Math.ceil(waitMs / 60000)} min` : 'Add this amount'}
            variant="ghost"
            disabled={coolingDown}
            loading={busy}
            onPress={() => run(async () => {
              const amount = Number(customAmount);
              if (!profile) throw new Error('Profile not loaded yet.');
              if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter an amount first.');
              setGoal(await logProgress(profile, goal, amount));
              setCustomAmount('');
              await refreshProfile();
            })}
          />
          <Button
            label="I finished this goal"
            loading={busy}
            onPress={() => run(async () => {
              if (!profile) throw new Error('Profile not loaded yet.');
              const result = await completeGoal(profile, goal);
              await refreshProfile();
              await load();
              const lines = [`Goal complete. +${result.xpEarned} XP`];
              if (result.leveledUp) {
                lines.push(`LEVEL UP! You are now Level ${result.levelAfter} · ${result.newLevelTitle}`);
              }
              if (result.attributeGains.length > 0) {
                lines.push(
                  'Attributes: ' + result.attributeGains
                    .map((g) => `${ATTRIBUTE_LABELS[g.key]} +${g.points}`).join(' · '),
                );
              }
              for (const a of result.achievementsUnlocked) {
                lines.push(`Achievement unlocked: ${a.title}`);
              }
              if (goal.personal_reward) {
                lines.push(`Reward unlocked: ${goal.personal_reward} — claim it below or in Rewards.`);
              }
              if (result.note) lines.push(result.note);
              setCelebration(lines.join('\n'));
            })}
          />
        </>
      ) : null}

      {goal.status === 'completed' && goal.personal_reward && !goal.reward_claimed_at ? (
        <Button
          label={`Claim reward: ${goal.personal_reward}`}
          loading={busy}
          onPress={() => run(async () => {
            await claimReward(goal.id);
            await load();
            setCelebration(`Reward claimed: ${goal.personal_reward}. You earned it.`);
          })}
        />
      ) : null}
      {goal.status === 'completed' && goal.reward_claimed_at ? (
        <Subtitle>Reward claimed. Well earned.</Subtitle>
      ) : null}

      {goal.status !== 'completed' ? (
        <>
          <Button
            label={goal.status === 'paused' ? 'Resume goal' : 'Pause goal'}
            variant="ghost"
            loading={busy}
            onPress={() => run(async () => {
              await setGoalStatus(goal.id, goal.status === 'paused' ? 'active' : 'paused');
              await load();
            })}
          />
          <Button
            label="Edit goal"
            variant="ghost"
            onPress={() => router.push({ pathname: '/(tabs)/create', params: { id: goal.id } })}
          />
        </>
      ) : null}

      <Button
        label="Delete goal"
        variant="danger"
        loading={busy}
        onPress={() => Alert.alert(
          'Delete this goal?',
          'The record of what you did for this goal will be deleted too. XP already earned stays.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete', style: 'destructive',
              onPress: () => run(async () => {
                await deleteGoal(goal.id);
                router.replace('/(tabs)/goals');
              }),
            },
          ],
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  heading: { fontSize: 20, fontWeight: '800' },
});
