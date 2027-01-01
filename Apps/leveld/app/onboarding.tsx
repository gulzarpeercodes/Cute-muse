import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/providers/AuthProvider';
import { updateProfile } from '../src/services/auth';
import { createGoal } from '../src/services/goals';
import { CATEGORIES, addDays, isoDate } from '../src/constants';
import { Button, Chip, ErrorText, Screen, Subtitle, TextField, Title } from '../src/components/ui';
import { spacing, useColors } from '../src/theme';

export default function Onboarding() {
  const router = useRouter();
  const c = useColors();
  const { session, refreshProfile } = useAuth();
  const [username, setUsername] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [firstGoal, setFirstGoal] = useState('');
  const [reward, setReward] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function toggle(category: string) {
    setInterests((prev) =>
      prev.includes(category) ? prev.filter((x) => x !== category) : [...prev, category]);
  }

  async function onFinish() {
    if (!session) { router.replace('/(auth)/login'); return; }
    if (username.trim().length < 3) { setError('Choose a username (at least 3 characters).'); return; }
    if (interests.length === 0) { setError('Pick at least one area you want to improve.'); return; }
    setLoading(true); setError(null);
    try {
      await updateProfile(session.user.id, {
        username: username.trim(), interests, onboarded: true,
      });
      if (firstGoal.trim()) {
        const today = isoDate(new Date());
        await createGoal(session.user.id, {
          title: firstGoal.trim(),
          description: null,
          category: interests[0],
          duration_type: 'weekly',
          start_date: today,
          deadline: addDays(today, 7),
          difficulty: 'medium',
          target_value: 1,
          unit: 'times',
          personal_reward: reward.trim() || null,
        });
      }
      await refreshProfile();
      router.replace('/(tabs)');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. That username may be taken.');
    } finally { setLoading(false); }
  }

  return (
    <Screen>
      <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        <Title>Welcome to LEVELD</Title>
        <Subtitle>Your Life. Your Level. Tell us who you are and what you want to improve.</Subtitle>
      </View>
      <ErrorText message={error} />
      <TextField label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" placeholder="e.g. muhammad" />
      <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1 }}>
        WHAT DO YOU WANT TO IMPROVE?
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {CATEGORIES.map((cat) => (
          <Chip key={cat} label={cat} selected={interests.includes(cat)} onPress={() => toggle(cat)} />
        ))}
      </View>
      <TextField label="Your first goal (optional, 1 week)" value={firstGoal} onChangeText={setFirstGoal} placeholder="e.g. Read 20 pages" />
      <TextField label="Reward when you finish it (optional)" value={reward} onChangeText={setReward} placeholder="e.g. Buy a new book" />
      <Button label="Start levelling up" onPress={onFinish} loading={loading} />
    </Screen>
  );
}
