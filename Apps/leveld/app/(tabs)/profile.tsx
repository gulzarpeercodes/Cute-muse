import React, { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import { signOut, updateProfile } from '../../src/services/auth';
import { levelFromXp } from '../../src/lib/xp';
import { CATEGORIES, motivationForToday } from '../../src/constants';
import { Button, Chip, ErrorText, MenuRow, ProgressBar, Screen, SectionHeading, Subtitle, TextField, Title } from '../../src/components/ui';
import { spacing, useColors } from '../../src/theme';
import { normalizeAttributes } from '../../src/lib/attributes';
import { computeStats, listAchievements } from '../../src/services/progression';
import { AchievementsCard, AttributesCard } from '../../src/components/Progression';
import type { UserStats } from '../../src/lib/achievements';
import type { MessagePrivacy, Visibility } from '../../src/types';

export default function Profile() {
  const c = useColors();
  const router = useRouter();
  const { session, profile, refreshProfile } = useAuth();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [country, setCountry] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>('friends');
  const [messagePrivacy, setMessagePrivacy] = useState<MessagePrivacy>('friends');
  const [twinOptIn, setTwinOptIn] = useState(false);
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
    setDisplayName(profile?.display_name ?? '');
    setBio(profile?.bio ?? '');
    setCountry(profile?.country ?? '');
    setIsPublic(profile?.is_public ?? false);
    setVisibility(profile?.achievement_visibility ?? 'friends');
    setMessagePrivacy(profile?.message_privacy ?? 'friends');
    setTwinOptIn(profile?.twin_opt_in ?? false);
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
      await updateProfile(session.user.id, {
        username: username.trim(), interests,
        display_name: displayName.trim() || null,
        bio: bio.trim() || null,
        country: country.trim() || null,
        is_public: isPublic,
        achievement_visibility: visibility,
        message_privacy: messagePrivacy,
        twin_opt_in: twinOptIn && isPublic,
      });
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
      <Text style={{ color: c.text, fontSize: 15, fontWeight: '600', lineHeight: 21 }}>
        {motivationForToday()}
      </Text>
      <View style={{ gap: spacing.sm }}>
        <Subtitle>
          {level.xpIntoLevel} / {level.xpNeededForNext} XP toward Level {level.level + 1}
        </Subtitle>
        <ProgressBar percent={level.progressPercent} />
      </View>
      <AttributesCard attributes={normalizeAttributes(profile?.attributes)} />
      <AchievementsCard unlockedKeys={unlockedKeys} stats={stats} />
      <SectionHeading>Explore</SectionHeading>
      <MenuRow title="Rewards" subtitle="Rewards you have unlocked and claimed"
        onPress={() => router.push('/(tabs)/rewards')} />
      <MenuRow title="Friends & Social" subtitle="Friends, feed, leaderboards, Progress Twin"
        onPress={() => router.push('/(tabs)/social')} />
      <MenuRow title="Progress & statistics" subtitle="Charts, streaks and detailed analytics"
        onPress={() => router.push('/(tabs)/progress')} />
      <MenuRow title="Challenges & Boss Battles" subtitle="Timed challenges with daily check-ins"
        onPress={() => router.push('/challenges')} />
      <MenuRow title="LEVELD Coach" subtitle="Simple next steps from your real goals"
        onPress={() => router.push('/coach')} />
      <MenuRow title="Year Wrapped" subtitle="Your year in review"
        onPress={() => router.push('/wrapped')} />
      <SectionHeading>Settings</SectionHeading>
      <MenuRow title="Replay tutorial" subtitle="See the beginner guide again"
        onPress={() => router.push({ pathname: '/onboarding', params: { revisit: '1' } })} />
      <ErrorText message={error} />
      {saved ? <Subtitle>Saved.</Subtitle> : null}
      <TextField label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" />
      <TextField label="Display name" value={displayName} onChangeText={setDisplayName} />
      <TextField label="Bio" value={bio} onChangeText={setBio} multiline
        placeholder="What are you working toward?" />
      <TextField label="Country" value={country} onChangeText={setCountry}
        placeholder="e.g. India" />
      <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1 }}>
        PRIVACY & SOCIAL
      </Text>
      <Subtitle>
        Your goals are always private. A public profile shows only your
        username, level, XP, streak, achievements and attributes — never
        your email or goals.
      </Subtitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Chip label="Private profile" selected={!isPublic} onPress={() => setIsPublic(false)} />
        <Chip label="Public profile" selected={isPublic} onPress={() => setIsPublic(true)} />
      </View>
      <Subtitle>Who sees your achievements, level-ups and goal completions?</Subtitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {(['public', 'friends', 'private'] as Visibility[]).map((v) => (
          <Chip key={v} label={v[0].toUpperCase() + v.slice(1)}
            selected={visibility === v} onPress={() => setVisibility(v)} />
        ))}
      </View>
      <Subtitle>Who can message you?</Subtitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Chip label="Friends only" selected={messagePrivacy === 'friends'}
          onPress={() => setMessagePrivacy('friends')} />
        <Chip label="Nobody" selected={messagePrivacy === 'nobody'}
          onPress={() => setMessagePrivacy('nobody')} />
      </View>
      <Subtitle>
        Progress Twin matches you with people improving similar areas.
        It needs a public profile; turn it off any time to leave matching.
      </Subtitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Chip label="Progress Twin on" selected={twinOptIn && isPublic}
          onPress={() => { setTwinOptIn(true); setIsPublic(true); }} />
        <Chip label="Progress Twin off" selected={!twinOptIn}
          onPress={() => setTwinOptIn(false)} />
      </View>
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
        Social settings need supabase/phase4.sql run once in Supabase.
        Profile picture upload arrives in a later phase.
      </Subtitle>
    </Screen>
  );
}
