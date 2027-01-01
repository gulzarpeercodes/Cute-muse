import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../src/providers/AuthProvider';
import { updateProfile } from '../src/services/auth';
import { createGoal } from '../src/services/goals';
import { CATEGORIES, addDays, isoDate } from '../src/constants';
import {
  Button, Chip, ErrorText, ProgressBar, Screen, Subtitle, TextField, Title,
} from '../src/components/ui';
import { spacing, useColors } from '../src/theme';

export const TUTORIAL_KEY = 'leveld.tutorialSeen.v1';

// Beginner tutorial in 6 small steps. New users land here from the front
// door (profile.onboarded = false). Existing users are never forced
// through it; they can replay it from Profile (?revisit=1), where it
// explains without changing their username/interests unless they edit.
export default function Onboarding() {
  const router = useRouter();
  const c = useColors();
  const { session, profile, refreshProfile } = useAuth();
  const params = useLocalSearchParams<{ revisit?: string }>();
  const revisit = params.revisit === '1';

  const [step, setStep] = useState(0);
  const [username, setUsername] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [firstGoal, setFirstGoal] = useState('');
  const [reward, setReward] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (profile) {
      setUsername(profile.username ?? '');
      setInterests(profile.interests ?? []);
    }
  }, [profile]);

  const TOTAL = 6;

  function toggle(category: string) {
    setInterests((prev) =>
      prev.includes(category) ? prev.filter((x) => x !== category) : [...prev, category]);
  }

  async function finish() {
    if (!session) { router.replace('/(auth)/login'); return; }
    setLoading(true); setError(null);
    try {
      await AsyncStorage.setItem(
        `${TUTORIAL_KEY}.${session.user.id}`, new Date().toISOString(),
      ).catch(() => { /* local only; never block onboarding */ });
      if (!revisit || username.trim() !== (profile?.username ?? '')) {
        await updateProfile(session.user.id, {
          ...(username.trim().length >= 3 ? { username: username.trim() } : {}),
          interests,
          onboarded: true,
        });
      } else if (!profile?.onboarded) {
        await updateProfile(session.user.id, { onboarded: true });
      }
      if (firstGoal.trim()) {
        const today = isoDate(new Date());
        await createGoal(session.user.id, {
          title: firstGoal.trim(),
          description: null,
          category: interests[0] ?? 'Personal discipline',
          duration_type: 'weekly',
          start_date: today,
          deadline: addDays(today, 6),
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

  function next() {
    setError(null);
    if (step === 0 && !revisit && username.trim().length < 3) {
      setError('Choose a username (at least 3 characters). You can change it later.');
      return;
    }
    if (step === 1 && interests.length === 0) {
      setError('Pick at least one area you want to improve.');
      return;
    }
    if (step >= TOTAL - 1) { finish(); return; }
    setStep(step + 1);
  }

  const big = { color: c.text, fontSize: 17, lineHeight: 25 };

  return (
    <Screen>
      <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1 }}>
          STEP {step + 1} OF {TOTAL}
        </Text>
        <ProgressBar percent={((step + 1) / TOTAL) * 100} />
      </View>
      <ErrorText message={error} />

      {step === 0 ? (
        <>
          <Title>Welcome to LEVELD</Title>
          <Text style={big}>
            LEVELD turns your real-life goals into a simple game. Set a goal,
            do a little each day, and level up as you improve.
          </Text>
          <TextField
            label="Choose a username"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            placeholder="e.g. muhammad"
          />
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Title>What do you want to improve?</Title>
          <Subtitle>Pick one or more. This helps LEVELD suggest good goals.</Subtitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {CATEGORIES.map((cat) => (
              <Chip key={cat} label={cat} selected={interests.includes(cat)} onPress={() => toggle(cat)} />
            ))}
          </View>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Title>Your first goal</Title>
          <Text style={big}>
            A goal is one clear thing to finish. Keep it small — small wins
            build momentum.
          </Text>
          <TextField
            label="First goal (1 week, optional)"
            value={firstGoal}
            onChangeText={setFirstGoal}
            placeholder="e.g. Read 20 pages"
          />
          <Subtitle>You can also skip this and create goals later with the + button.</Subtitle>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Title>XP and levels</Title>
          <Text style={big}>
            Finishing goals earns XP (experience points). Harder and longer
            goals earn more.
          </Text>
          <Text style={big}>
            Enough XP raises your level — from Novice all the way to Legend.
            Your level is simply proof of progress, nothing to stress about.
          </Text>
        </>
      ) : null}

      {step === 4 ? (
        <>
          <Title>Reward yourself</Title>
          <Text style={big}>
            When you create a goal, you can promise yourself a reward for
            finishing it — a book, a meal out, anything you enjoy.
          </Text>
          <TextField
            label="Reward for your first goal (optional)"
            value={reward}
            onChangeText={setReward}
            placeholder="e.g. Buy a new book"
          />
        </>
      ) : null}

      {step === 5 ? (
        <>
          <Title>You are ready</Title>
          <Text style={big}>
            That is everything. Open Home each day, tick off today&apos;s goals,
            and watch your level grow.
          </Text>
          <Subtitle>
            Advanced features — statistics, achievements, friends and
            challenges — are waiting in your Profile whenever you want them.
          </Subtitle>
        </>
      ) : null}

      <Button
        label={step >= TOTAL - 1 ? 'Start levelling up' : 'Continue'}
        onPress={next}
        loading={loading}
      />
      {step > 0 ? (
        <Button label="Back" variant="ghost" onPress={() => { setError(null); setStep(step - 1); }} />
      ) : null}
      <Pressable onPress={finish} style={{ paddingVertical: spacing.sm }} accessibilityRole="button">
        <Text style={{ color: c.muted, textAlign: 'center', fontWeight: '600' }}>
          Skip tutorial
        </Text>
      </Pressable>
    </Screen>
  );
}
