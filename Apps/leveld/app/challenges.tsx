import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../src/providers/AuthProvider';
import { CHALLENGE_TEMPLATES, challengeProgress } from '../src/lib/challenges';
import { joinChallenge, listMyChallenges, type MyChallenge } from '../src/services/challenges';
import { isoDate } from '../src/constants';
import {
  BackButton, Button, EmptyState, ErrorText, ProgressBar, Screen, Subtitle, TextField, Title,
} from '../src/components/ui';
import { radius, spacing, useColors } from '../src/theme';

export default function Challenges() {
  const c = useColors();
  const router = useRouter();
  const { session } = useAuth();
  const [mine, setMine] = useState<MyChallenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rewardDraft, setRewardDraft] = useState<Record<string, string>>({});
  const [joining, setJoining] = useState<string | null>(null);
  const today = isoDate(new Date());

  const load = useCallback(async () => {
    if (!session) return;
    setError(null);
    try { setMine(await listMyChallenges(session.user.id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load challenges.'); }
    finally { setLoading(false); }
  }, [session]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function onJoin(key: string) {
    if (!session) return;
    const template = CHALLENGE_TEMPLATES.find((t) => t.key === key);
    if (!template) return;
    setJoining(key); setError(null);
    try {
      const joined = await joinChallenge(session.user.id, template, rewardDraft[key] ?? null);
      router.push({ pathname: '/challenge/[id]', params: { id: joined.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not join that challenge.');
    } finally { setJoining(null); }
  }

  const activeKeys = new Set(
    mine.filter((m) => m.challenge.status === 'active').map((m) => m.challenge.template_key),
  );

  return (
    <Screen>
      <BackButton label="Back" fallback="/(tabs)/goals" />
      <Title>Challenges</Title>
      <Subtitle>
        Structured challenges and boss battles. Check in daily, earn XP,
        and claim the reward you set for yourself.
      </Subtitle>
      <ErrorText message={error} />
      {loading ? <ActivityIndicator color={c.text} /> : null}

      <Text style={[styles.heading, { color: c.text }]}>My challenges</Text>
      {!loading && mine.length === 0
        ? <EmptyState title="No challenges yet" body="Join one below and check in every day." />
        : mine.map(({ challenge, checkins }) => {
          const p = challengeProgress(challenge, checkins, today);
          return (
            <Pressable
              key={challenge.id}
              onPress={() => router.push({ pathname: '/challenge/[id]', params: { id: challenge.id } })}
              style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}
            >
              <View style={styles.row}>
                <Text style={{ color: c.text, fontWeight: '700', flex: 1 }}>{challenge.title}</Text>
                <Text style={{ color: c.muted, textTransform: 'capitalize' }}>{challenge.status}</Text>
              </View>
              {challenge.kind === 'boss' && p.hpRemaining !== null ? (
                <Text style={{ color: c.muted }}>
                  {challenge.boss_name} HP: {p.hpRemaining} / {challenge.boss_hp_max}
                </Text>
              ) : null}
              <ProgressBar percent={p.percent} />
              <Text style={{ color: c.muted }}>
                {p.percent}% · {p.checkinDays} check-in{p.checkinDays === 1 ? '' : 's'}
                {challenge.status === 'active'
                  ? ` · ${p.daysLeft} days left${p.checkedInToday ? ' · checked in today ✓' : ''}`
                  : ''}
              </Text>
            </Pressable>
          );
        })}

      <Text style={[styles.heading, { color: c.text }]}>Join a challenge</Text>
      {CHALLENGE_TEMPLATES.map((t) => (
        <View key={t.key} style={[styles.card, {
          backgroundColor: t.kind === 'boss' ? c.accent : c.surface,
          borderColor: t.kind === 'boss' ? c.accent : c.border,
        }]}>
          <Text style={{
            color: t.kind === 'boss' ? c.onAccent : c.text, fontWeight: '800', fontSize: 17,
          }}>
            {t.title}
          </Text>
          <Text style={{ color: t.kind === 'boss' ? c.onAccent : c.muted }}>{t.description}</Text>
          <Text style={{ color: t.kind === 'boss' ? c.onAccent : c.muted }}>
            {t.durationDays} days · {t.dailyTarget} {t.unit}/day · {t.xpReward} XP
            {t.kind === 'boss' ? ` · Boss HP ${t.bossHpMax}` : ''}
          </Text>
          <TextField
            label="Your reward"
            value={rewardDraft[t.key] ?? t.suggestedReward}
            onChangeText={(v) => setRewardDraft((d) => ({ ...d, [t.key]: v }))}
          />
          <Button
            label={activeKeys.has(t.key) ? 'Already in progress' : `Join · ${t.durationDays} days`}
            disabled={activeKeys.has(t.key)}
            loading={joining === t.key}
            onPress={() => onJoin(t.key)}
          />
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  heading: { fontSize: 20, fontWeight: '800', marginTop: spacing.sm },
});
