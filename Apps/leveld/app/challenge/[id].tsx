import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { challengeProgress, challengeTargetTotal } from '../../src/lib/challenges';
import {
  abandonChallenge, checkIn, claimChallengeReward, getMyChallenge,
  type CheckinResult, type MyChallenge,
} from '../../src/services/challenges';
import { isoDate } from '../../src/constants';
import {
  BackButton, Button, Chip, ErrorText, ProgressBar, Screen, Subtitle, TextField, Title,
} from '../../src/components/ui';
import { radius, spacing, useColors } from '../../src/theme';

export default function ChallengeDetail() {
  const c = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile, refreshProfile } = useAuth();
  const [mine, setMine] = useState<MyChallenge | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckinResult | null>(null);
  const today = isoDate(new Date());

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    try { setMine(await getMyChallenge(id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load this challenge.'); }
    finally { setLoading(false); }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) return <Screen><ActivityIndicator color={c.text} /></Screen>;
  if (!mine) {
    return (
      <Screen>
        <Title>Challenge not found</Title>
        <ErrorText message={error} />
        <Button label="Back to challenges" onPress={() => router.replace('/challenges')} />
      </Screen>
    );
  }

  const { challenge, checkins } = mine;
  const p = challengeProgress(challenge, checkins, today);
  const isBoss = challenge.kind === 'boss';

  async function onCheckIn(amount: number) {
    if (!profile || amount <= 0) return;
    setBusy(true); setError(null);
    try {
      const r = await checkIn(profile, mine as MyChallenge, amount);
      setResult(r);
      setMine({ challenge: r.challenge, checkins: r.checkins });
      setCustom('');
      await refreshProfile();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check-in failed.');
    } finally { setBusy(false); }
  }

  function confirmAbandon() {
    Alert.alert('Abandon challenge?', 'Your check-ins stay saved, but the challenge ends without XP.', [
      { text: 'Keep going', style: 'cancel' },
      {
        text: 'Abandon', style: 'destructive',
        onPress: async () => {
          try { await abandonChallenge(challenge.id); await load(); }
          catch (e) { setError(e instanceof Error ? e.message : 'Could not abandon.'); }
        },
      },
    ]);
  }

  return (
    <Screen>
      <BackButton label="Back to challenges" fallback="/challenges" />
      <Subtitle>{isBoss ? 'BOSS BATTLE' : 'CHALLENGE'} · {challenge.category}</Subtitle>
      <Title>{challenge.title}</Title>
      <Subtitle>
        {challenge.daily_target} {challenge.unit} a day for {challenge.duration_days} days
        {' '}· {challenge.xp_reward} XP · ends {challenge.ends_on}
      </Subtitle>
      <ErrorText message={error} />

      {result?.completed ? (
        <View style={[styles.card, { backgroundColor: c.accent, borderColor: c.accent }]}>
          <Text style={{ color: c.onAccent, fontSize: 22, fontWeight: '800' }}>
            {isBoss ? `${challenge.boss_name ?? 'Boss'} defeated.` : 'Challenge complete.'}
          </Text>
          <Text style={{ color: c.onAccent }}>
            +{result.xpEarned} XP{result.leveledUp ? ` · Level ${result.newLevel} reached` : ''}
          </Text>
          {result.xpNote ? <Text style={{ color: c.onAccent }}>{result.xpNote}</Text> : null}
          {challenge.personal_reward ? (
            <Text style={{ color: c.onAccent, fontWeight: '700' }}>
              Your reward is unlocked: {challenge.personal_reward}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        {isBoss && p.hpRemaining !== null ? (
          <>
            <View style={styles.row}>
              <Text style={{ color: c.text, fontWeight: '800', fontSize: 17 }}>
                {challenge.boss_name}
              </Text>
              <Text style={{ color: c.muted }}>
                HP {p.hpRemaining} / {challenge.boss_hp_max}
              </Text>
            </View>
            <ProgressBar percent={challenge.boss_hp_max
              ? (p.hpRemaining / challenge.boss_hp_max) * 100 : 0} />
            <Text style={{ color: c.muted }}>
              Damage dealt: {p.damageDealt}. Every check-in weakens the boss.
            </Text>
          </>
        ) : null}
        <ProgressBar percent={p.percent} />
        <Text style={{ color: c.muted }}>
          {p.totalAmount} / {challengeTargetTotal(challenge)} {challenge.unit} · {p.percent}%
          {' '}· {p.checkinDays} check-in{p.checkinDays === 1 ? '' : 's'}
          {challenge.status === 'active' ? ` · ${p.daysLeft} days left` : ` · ${challenge.status}`}
        </Text>
        {challenge.personal_reward ? (
          <Text style={{ color: c.text, fontWeight: '600' }}>
            Reward: {challenge.personal_reward}
            {challenge.reward_claimed_at ? ' (claimed ✓)' : ''}
          </Text>
        ) : null}
      </View>

      {challenge.status === 'active' ? (
        <>
          <Text style={[styles.heading, { color: c.text }]}>
            {p.checkedInToday ? 'Add to today’s check-in' : 'Check in for today'}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {[0.5, 1, 1.5].map((mult) => {
              const amount = Math.round(challenge.daily_target * mult * 10) / 10;
              return (
                <Chip
                  key={mult}
                  label={`${amount} ${challenge.unit}`}
                  selected={false}
                  onPress={() => onCheckIn(amount)}
                />
              );
            })}
          </View>
          <TextField
            label={`Custom amount (${challenge.unit})`}
            value={custom} onChangeText={setCustom} keyboardType="numeric"
            placeholder={String(challenge.daily_target)}
          />
          <Button
            label={isBoss ? 'Deal damage' : 'Check in'}
            loading={busy}
            disabled={!(Number(custom) > 0)}
            onPress={() => onCheckIn(Number(custom))}
          />
          <Subtitle>
            One check-in per day; extra effort counts up to double the daily
            target, so a challenge cannot be finished in one sitting.
          </Subtitle>
          <Button label="Abandon challenge" variant="danger" onPress={confirmAbandon} />
        </>
      ) : null}

      {challenge.status === 'completed' && !challenge.reward_claimed_at ? (
        <Button
          label="Claim my reward"
          loading={busy}
          onPress={async () => {
            setBusy(true);
            try {
              await claimChallengeReward(challenge.id);
              await load();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not claim.');
            } finally { setBusy(false); }
          }}
        />
      ) : null}

      <Text style={[styles.heading, { color: c.text }]}>Check-in history</Text>
      {checkins.length === 0
        ? <Subtitle>No check-ins yet. Today is day one.</Subtitle>
        : [...checkins].reverse().map((x) => (
          <View key={x.id} style={styles.row}>
            <Text style={{ color: c.text }}>{x.checkin_date}</Text>
            <Text style={{ color: c.muted }}>
              {x.amount} {challenge.unit}{isBoss ? ` · ${x.damage} damage` : ''}
            </Text>
          </View>
        ))}
      <Button label="All challenges" variant="ghost" onPress={() => router.replace('/challenges')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  heading: { fontSize: 20, fontWeight: '800', marginTop: spacing.sm },
});
