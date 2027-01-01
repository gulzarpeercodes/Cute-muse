import React, { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { signOut, updateProfile } from '../../src/services/auth';
import { levelFromXp } from '../../src/lib/xp';
import { CATEGORIES } from '../../src/constants';
import { Button, Chip, ErrorText, Screen, Subtitle, TextField, Title } from '../../src/components/ui';
import { spacing, useColors } from '../../src/theme';
import { normalizeAttributes } from '../../src/lib/attributes';
import { computeStats, listAchievements } from '../../src/services/progression';
import { AchievementsCard, AttributesCard } from '../../src/components/Progression';
import type { UserStats } from '../../src/lib/achievements';

export default function Profile() {
  const c = useColors();
  const router = useRouter();
  const { session, profile, refreshProfile } = useAuth();
  const [username, setUsername] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);
  const [unlockedKeys, setUnlockedKeys] = useState<Set<string>>(new Set());
  const [stats, setStats] = useState<UserStats | null>(null);

  useFocusEffect(useCallback(() => {
    if (!session || !profile) return;
    Promise.all([listAchievements(session.user.id), computeStats(profile)])
      .then(([achievements, userStats]) => {
        setUnlockedKeys(new Set(achievements.map((a) => a.achievement_key)));
        setStats(userStats);
      })
      .catch(() => { /* profile editing still works without Phase 2 data */ });
  }, [session, profile]));

  useEffect(() => {
    setUsername(profile?.username ?? '');
    setInterests(profile?.interests ?? []);
  }, [profile]);

  const level = levelFromXp(profile?.total_xp ?? 0);

  function toggle(category: string) {
    setInterests((prev) =>
      prev.includes(category) ? prev.filter((x) => x !== category) : [...prev, category]);
  }

  async function onSave() {
    if (!session) return;
    if (username.trim().length < 3) { setError('Username needs at least 3 characters.'); return; }
    setLoading(true); setError(null); setSaved(false);
    try {
      await updateProfile(session.user.id, { username: username.trim(), interests });
      await refreshProfile();
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. That username may be taken.');
    } finally { setLoading(false); }
  }

  async function onSignOut() {
    await signOut();
    router.replace('/(auth)/login');
  }

  return (
    <Screen>
      <Title>{profile?.username ?? 'Profile'}</Title>
      <Subtitle>
        Level {level.level} · {level.title} · {profile?.total_xp ?? 0} XP · {profile?.email ?? ''}
      </Subtitle>
      <Subtitle>
        Streak: {profile?.current_streak ?? 0} day{(profile?.current_streak ?? 0) === 1 ? '' : 's'}
        {' '}· Longest: {profile?.longest_streak ?? 0} days
      </Subtitle>
      <AttributesCard attributes={normalizeAttributes(profile?.attributes)} />
      <AchievementsCard unlockedKeys={unlockedKeys} stats={stats} />
      <Button label="View progress" variant="ghost" onPress={() => router.push('/(tabs)/progress')} />
      <ErrorText message={error} />
      {saved ? <Subtitle>Saved.</Subtitle> : null}
      <TextField label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" />
      <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1 }}>
        AREAS YOU ARE IMPROVING
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {CATEGORIES.map((cat) => (
          <Chip key={cat} label={cat} selected={interests.includes(cat)} onPress={() => toggle(cat)} />
        ))}
      </View>
      <Button label="Save profile" onPress={onSave} loading={loading} />
      <Button label="Log out" variant="ghost" onPress={onSignOut} />
      <Subtitle>
        Profile picture upload, public/private profiles and friends arrive in
        later phases (see README roadmap). Your goals are private: only you
        can see them.
      </Subtitle>
    </Screen>
  );
}
