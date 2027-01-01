import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { createGoal, getGoal, updateGoal } from '../../src/services/goals';
import { promisedXp } from '../../src/lib/xp';
import { CATEGORIES, DIFFICULTIES, DURATIONS, addDays, isoDate } from '../../src/constants';
import { Button, Chip, ErrorText, Screen, Subtitle, TextField, Title } from '../../src/components/ui';
import { spacing, useColors } from '../../src/theme';
import type { Difficulty, DurationType } from '../../src/types';

// One form for creating a goal and editing one (opened with ?id=...).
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
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!editingId) return;
    getGoal(editingId).then((goal) => {
      if (!goal) return;
      setTitle(goal.title);
      setDescription(goal.description ?? '');
      setCategory(goal.category);
      setDuration(goal.duration_type);
      setDifficulty(goal.difficulty);
      setTarget(String(goal.target_value));
      setUnit(goal.unit);
      setReward(goal.personal_reward ?? '');
    }).catch(() => setError('Could not load that goal for editing.'));
  }, [editingId]);

  async function onSave() {
    if (!session) { router.replace('/(auth)/login'); return; }
    const targetValue = Number(target);
    if (!title.trim()) { setError('Give your goal a title.'); return; }
    if (!Number.isFinite(targetValue) || targetValue <= 0) {
      setError('Target must be a number bigger than 0, like 20 pages or 5 workouts.');
      return;
    }
    const days = duration === 'custom'
      ? Math.max(1, Number(customDays) || 14)
      : DURATIONS.find((d) => d.value === duration)?.days ?? 7;
    const today = isoDate(new Date());
    const input = {
      title: title.trim(),
      description: description.trim() || null,
      category,
      duration_type: duration,
      start_date: today,
      deadline: addDays(today, days),
      difficulty,
      target_value: targetValue,
      unit: unit.trim() || 'times',
      personal_reward: reward.trim() || null,
    };
    setLoading(true); setError(null);
    try {
      if (editingId) {
        await updateGoal(editingId, input);
        router.back();
      } else {
        const goal = await createGoal(session.user.id, input);
        router.replace({ pathname: '/goal/[id]', params: { id: goal.id } });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your goal.');
    } finally { setLoading(false); }
  }

  const label = { color: c.muted, fontSize: 12, fontWeight: '700' as const, letterSpacing: 1 };

  return (
    <Screen>
      <Title>{editingId ? 'Edit goal' : 'New goal'}</Title>
      <Subtitle>
        Worth {promisedXp(difficulty, duration)} XP when completed.
        Harder and longer goals earn more.
      </Subtitle>
      <ErrorText message={error} />
      <TextField label="Goal title" value={title} onChangeText={setTitle} placeholder="e.g. Read 20 pages" />
      <TextField label="Description (optional)" value={description} onChangeText={setDescription} placeholder="Why does this matter to you?" multiline />
      <Text style={label}>CATEGORY</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {CATEGORIES.map((cat) => (
          <Chip key={cat} label={cat} selected={category === cat} onPress={() => setCategory(cat)} />
        ))}
      </View>
      <Text style={label}>DURATION</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {DURATIONS.map((d) => (
          <Chip key={d.value} label={d.label} selected={duration === d.value} onPress={() => setDuration(d.value)} />
        ))}
      </View>
      {duration === 'custom'
        ? <TextField label="How many days?" value={customDays} onChangeText={setCustomDays} keyboardType="numeric" />
        : null}
      <Text style={label}>DIFFICULTY</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {DIFFICULTIES.map((d) => (
          <Chip key={d.value} label={d.label} selected={difficulty === d.value} onPress={() => setDifficulty(d.value)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <View style={{ flex: 1 }}>
          <TextField label="Target amount" value={target} onChangeText={setTarget} keyboardType="numeric" placeholder="20" />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label="Unit" value={unit} onChangeText={setUnit} placeholder="pages / workouts / hours" />
        </View>
      </View>
      <TextField label="Your reward for finishing" value={reward} onChangeText={setReward} placeholder="e.g. Buy a new book" />
      <Button label={editingId ? 'Save changes' : 'Create goal'} onPress={onSave} loading={loading} />
    </Screen>
  );
}
