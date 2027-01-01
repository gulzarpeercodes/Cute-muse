import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { createGoal, getGoal, updateGoal } from '../../src/services/goals';
import { promisedXp } from '../../src/lib/xp';
import { CATEGORIES, DIFFICULTIES, DURATIONS, addDays, isoDate } from '../../src/constants';
import { BackButton, Button, Chip, ErrorText, Screen, Subtitle, TextField, Title } from '../../src/components/ui';
import { spacing, useColors } from '../../src/theme';
import type { Difficulty, DurationType, Goal } from '../../src/types';

// One simple form for creating a goal and editing one (opened with ?id=).
// Beginners see: name, category, duration, deadline, difficulty, reward.
// Target amount, unit and description live under "Advanced options".
export default function CreateGoal() {
  const c = useColors();
  const router = useRouter();
  const { session } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const editingId = typeof params.id === 'string' ? params.id : null;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Personal discipline');
  const [duration, setDuration] = useState<DurationType>('weekly');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [target, setTarget] = useState('1');
  const [unit, setUnit] = useState('times');
  const [customDays, setCustomDays] = useState('14');
  const [reward, setReward] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [original, setOriginal] = useState<Goal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!editingId) return;
    getGoal(editingId).then((goal) => {
      if (!goal) return;
      setOriginal(goal);
      setTitle(goal.title);
      setDescription(goal.description ?? '');
      setCategory(goal.category);
      setDuration(goal.duration_type);
      setDifficulty(goal.difficulty);
      setTarget(String(goal.target_value));
      setUnit(goal.unit);
      setReward(goal.personal_reward ?? '');
      if (goal.duration_type === 'custom') {
        const days = Math.round(
          (new Date(goal.deadline + 'T00:00:00').getTime()
            - new Date(goal.start_date + 'T00:00:00').getTime()) / 86400000,
        ) + 1;
        setCustomDays(String(Math.max(1, days)));
      }
    }).catch(() => setError('Could not load that goal for editing.'));
  }, [editingId]);

  const days = duration === 'custom'
    ? Math.max(1, Number(customDays) || 14)
    : DURATIONS.find((d) => d.value === duration)?.days ?? 7;
  // A 1-day (daily) goal is due today; a 7-day goal started today ends
  // in 6 days, so the span including today is exactly `days` days.
  const startDate = original?.start_date ?? isoDate(new Date());
  const deadline = original && original.duration_type === duration && duration !== 'custom'
    ? original.deadline
    : addDays(startDate, days - 1);

  async function onSave() {
    if (!session) { router.replace('/(auth)/login'); return; }
    const targetValue = Number(target);
    if (!title.trim()) { setError('Give your goal a name, like "Read 20 pages".'); return; }
    if (!Number.isFinite(targetValue) || targetValue <= 0) {
      setError('How many in total must be a number bigger than 0, like 20 pages or 5 workouts.');
      return;
    }
    const input = {
      title: title.trim(),
      description: description.trim() || null,
      category,
      duration_type: duration,
      // Editing keeps the original start date (and deadline, unless the
      // duration changed) instead of silently restarting the goal.
      start_date: startDate,
      deadline,
      difficulty,
      target_value: targetValue,
      unit: unit.trim() || 'times',
      personal_reward: reward.trim() || null,
    };
    setLoading(true); setError(null);
    try {
      if (editingId) {
        await updateGoal(editingId, input);
        // Back to the goal you were editing (or Goals if there's no
        // screen behind this one) — never a dead end.
        if (router.canGoBack()) router.back();
        else router.replace('/(tabs)/goals');
      } else {
        const goal = await createGoal(session.user.id, input);
        // Clear the form, then PUSH the new goal on top of the tabs so
        // the back button returns here instead of trapping the user.
        // (router.replace used to swap the whole tab screen for the
        // goal, leaving nothing to go back to.)
        setTitle(''); setDescription(''); setReward(''); setTarget('1');
        setUnit('times'); setShowAdvanced(false); setError(null);
        router.push({ pathname: '/goal/[id]', params: { id: goal.id } });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your goal.');
    } finally { setLoading(false); }
  }

  const label = { color: c.muted, fontSize: 12, fontWeight: '700' as const, letterSpacing: 1 };

  return (
    <Screen>
      {editingId
        ? <BackButton label="Back to goal" fallback="/(tabs)/goals" />
        : null}
      <Title>{editingId ? 'Edit goal' : 'New goal'}</Title>
      <Subtitle>
        One clear goal. Finish it to earn {promisedXp(difficulty, duration)} XP.
      </Subtitle>
      <ErrorText message={error} />
      <TextField label="Goal name" value={title} onChangeText={setTitle} placeholder="e.g. Read 20 pages" />
      <Text style={label}>CATEGORY</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {CATEGORIES.map((cat) => (
          <Chip key={cat} label={cat} selected={category === cat} onPress={() => setCategory(cat)} />
        ))}
      </View>
      <Text style={label}>HOW LONG?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {DURATIONS.map((d) => (
          <Chip key={d.value} label={d.label} selected={duration === d.value} onPress={() => setDuration(d.value)} />
        ))}
      </View>
      {duration === 'custom'
        ? <TextField label="How many days?" value={customDays} onChangeText={setCustomDays} keyboardType="numeric" />
        : null}
      <Subtitle>Deadline: {deadline}{duration === 'daily' ? ' (today)' : ''}</Subtitle>
      <Text style={label}>HOW HARD IS IT?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {DIFFICULTIES.map((d) => (
          <Chip key={d.value} label={d.label} selected={difficulty === d.value} onPress={() => setDifficulty(d.value)} />
        ))}
      </View>
      <TextField
        label="Reward for finishing (optional)"
        value={reward}
        onChangeText={setReward}
        placeholder="e.g. Buy a new book"
      />

      <Pressable
        onPress={() => setShowAdvanced((v) => !v)}
        accessibilityRole="button"
        style={{ paddingVertical: spacing.sm }}
      >
        <Text style={{ color: c.text, fontWeight: '700' }}>
          {showAdvanced ? 'Hide advanced options' : 'Advanced options'} {showAdvanced ? '▴' : '▾'}
        </Text>
        <Text style={{ color: c.muted, fontSize: 13 }}>
          How many you want to do in total, and a note to yourself. Most goals don&apos;t need these.
        </Text>
      </Pressable>
      {showAdvanced ? (
        <>
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <TextField label="How many in total?" value={target} onChangeText={setTarget} keyboardType="numeric" placeholder="20" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <TextField label="Of what? (pages, workouts…)" value={unit} onChangeText={setUnit} placeholder="pages / workouts" />
            </View>
          </View>
          <TextField
            label="Note to yourself (optional)"
            value={description}
            onChangeText={setDescription}
            placeholder="Why does this matter to you?"
            multiline
          />
        </>
      ) : null}

      <Button label={editingId ? 'Save changes' : 'Create goal'} onPress={onSave} loading={loading} />
      <MenuHintChallenges />
    </Screen>
  );
}

function MenuHintChallenges() {
  const router = useRouter();
  const c = useColors();
  return (
    <Pressable onPress={() => router.push('/challenges')} style={{ paddingVertical: spacing.sm }}>
      <Text style={{ color: c.muted, textAlign: 'center' }}>
        Want a ready-made challenge instead? <Text style={{ color: c.text, fontWeight: '700' }}>See challenges ›</Text>
      </Text>
    </Pressable>
  );
}
