import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { listGoals } from '../../src/services/goals';
import { claimReward, evaluateAchievements } from '../../src/services/progression';
import { goalPercent } from '../../src/components/GoalCard';
import { BackButton, Button, EmptyState, ErrorText, ProgressBar, Screen, Subtitle, Title } from '../../src/components/ui';
import { radius, spacing, useColors } from '../../src/theme';
import type { Goal } from '../../src/types';

// Rewards come from the personal_reward written on each goal:
// completed + unclaimed = Unlocked, nearly there = Upcoming,
// still working = Locked, claimed = Claimed.
export default function Rewards() {
  const c = useColors();
  const router = useRouter();
  const { session, profile, refreshProfile } = useAuth();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setError(null);
    try {
      setGoals(await listGoals(session.user.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load rewards.');
    } finally { setLoading(false); }
  }, [session]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const withReward = goals.filter((g) => g.personal_reward);
  const unlocked = withReward.filter((g) => g.status === 'completed' && !g.reward_claimed_at);
  const claimed = withReward.filter((g) => g.status === 'completed' && g.reward_claimed_at);
  const upcoming = withReward.filter(
    (g) => g.status === 'active' && goalPercent(g) >= 50,
  );
  const locked = withReward.filter(
    (g) => g.status !== 'completed' && !upcoming.includes(g),
  );

  async function onClaim(goal: Goal) {
    setBusyId(goal.id); setError(null); setNotice(null);
    try {
      await claimReward(goal.id);
      if (profile) {
        const unlockedNow = await evaluateAchievements(profile).catch(() => []);
        if (unlockedNow.length > 0) {
          setNotice(`Achievement unlocked: ${unlockedNow.map((a) => a.title).join(', ')}`);
        }
      }
      await refreshProfile();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not claim this reward.');
    } finally { setBusyId(null); }
  }

  function section(title: string, items: Goal[], empty: string) {
    return (
      <>
        <Text style={[styles.heading, { color: c.text }]}>{title}</Text>
        {items.length === 0
          ? <EmptyState title="Nothing here yet" body={empty} />
          : items.map((g) => (
            <View key={g.id} style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text style={{ color: c.text, fontSize: 17, fontWeight: '800' }}>{g.personal_reward}</Text>
              <Text style={{ color: c.muted }}>
                For: {g.title} · {g.status === 'completed' ? 'completed' : `${goalPercent(g)}% done`}
              </Text>
              {g.status !== 'completed' ? <ProgressBar percent={goalPercent(g)} /> : null}
              {title === 'Unlocked' ? (
                <Button
                  label="Claim reward"
                  loading={busyId === g.id}
                  onPress={() => onClaim(g)}
                />
              ) : null}
              {title === 'Claimed' && g.reward_claimed_at ? (
                <Text style={{ color: c.muted }}>
                  Claimed {new Date(g.reward_claimed_at).toLocaleDateString()}
                </Text>
              ) : null}
            </View>
          ))}
      </>
    );
  }

  return (
    <Screen>
      <BackButton label="Back to profile" fallback="/(tabs)/profile" />
      <Title>Rewards</Title>
      <Subtitle>Rewards you promised yourself. Finish the goal, claim the reward.</Subtitle>
      <ErrorText message={error} />
      {notice ? <Subtitle>{notice}</Subtitle> : null}
      {loading ? <ActivityIndicator color={c.text} /> : null}
      {!loading && withReward.length === 0 ? (
        <>
          <EmptyState
            title="No rewards yet"
            body="Add a personal reward when you create a goal, and it will appear here."
          />
          <Button label="+ New goal" onPress={() => router.push('/(tabs)/create')} />
        </>
      ) : (
        <>
          {section('Unlocked', unlocked, 'Complete a goal with a reward and it unlocks here.')}
          {section('Upcoming', upcoming, 'Goals past halfway will show their rewards here.')}
          {section('Locked', locked, 'Rewards on goals you are still working on stay locked here.')}
          {section('Claimed', claimed, 'Rewards you have claimed will be kept here.')}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  heading: { fontSize: 20, fontWeight: '800', marginTop: spacing.sm },
});
