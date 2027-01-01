import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import {
  blockUser, getPublicProfile, listBlocked, relationshipWith,
  removeFriendship, reportUser, respondToRequest, sendFriendRequest,
  unblockUser,
} from '../../src/services/social';
import { levelFromXp } from '../../src/lib/xp';
import { ATTRIBUTE_KEYS, ATTRIBUTE_LABELS, normalizeAttributes } from '../../src/lib/attributes';
import {
  Button, EmptyState, ErrorText, Screen, Subtitle, Title,
} from '../../src/components/ui';
import { spacing, useColors } from '../../src/theme';
import type { Friendship, PublicProfile } from '../../src/types';

export default function UserProfile() {
  const c = useColors();
  const router = useRouter();
  const { username } = useLocalSearchParams<{ username: string }>();
  const { session } = useAuth();
  const myId = session?.user.id;
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [rel, setRel] = useState<Friendship | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!username || !myId) return;
    setLoading(true); setError(null);
    try {
      const p = await getPublicProfile(username);
      setProfile(p);
      if (p && p.id !== myId) {
        const [r, blockedIds] = await Promise.all([
          relationshipWith(myId, p.id), listBlocked(myId),
        ]);
        setRel(r);
        setBlocked(blockedIds.includes(p.id));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this profile.');
    } finally { setLoading(false); }
  }, [username, myId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function act(fn: () => Promise<void>, done?: string) {
    setError(null); setNotice(null);
    try { await fn(); if (done) setNotice(done); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
  }

  if (loading) return <Screen><Subtitle>Loading…</Subtitle></Screen>;
  if (!profile) {
    return (
      <Screen>
        <ErrorText message={error} />
        <EmptyState title="Profile not available"
          body="This profile is private, does not exist, or is not visible to you." />
        <Button label="Back" variant="ghost" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/social')} />
      </Screen>
    );
  }

  const level = levelFromXp(profile.total_xp);
  const attributes = normalizeAttributes(profile.attributes);
  const isSelf = profile.id === myId;
  const isFriend = rel?.status === 'accepted';

  return (
    <Screen>
      <Title>{profile.display_name ?? profile.username}</Title>
      <Subtitle>
        @{profile.username} · Level {level.level} {level.title} · {profile.total_xp} XP
      </Subtitle>
      <Subtitle>
        {profile.current_streak}-day streak · {profile.achievements_count} achievements
        {profile.country ? ` · ${profile.country}` : ''}
        {profile.is_public ? '' : ' · Private profile (visible to friends)'}
      </Subtitle>
      {profile.bio ? <Text style={{ color: c.text }}>{profile.bio}</Text> : null}
      {profile.interests.length > 0 ? (
        <Subtitle>Improving: {profile.interests.join(', ')}</Subtitle>
      ) : null}
      <View style={{ gap: spacing.xs }}>
        {ATTRIBUTE_KEYS.map((k) => (
          <Text key={k} style={{ color: c.muted }}>
            {ATTRIBUTE_LABELS[k]}: {attributes[k]}
          </Text>
        ))}
      </View>
      <ErrorText message={error} />
      {notice ? <Subtitle>{notice}</Subtitle> : null}

      {!isSelf && myId ? (
        <>
          {isFriend ? (
            <>
              <Button label="Message" onPress={() => router.push({
                pathname: '/messages/[userId]',
                params: { userId: profile.id, username: profile.username },
              })} />
              <Button label="Remove friend" variant="ghost"
                onPress={() => rel && act(async () => removeFriendship(rel.id), 'Friend removed.')} />
            </>
          ) : rel?.status === 'pending' && rel.requester_id === myId ? (
            <Button label="Cancel friend request" variant="ghost"
              onPress={() => act(async () => removeFriendship(rel.id))} />
          ) : rel?.status === 'pending' ? (
            <>
              <Button label="Accept friend request"
                onPress={() => act(async () => respondToRequest(rel.id, true), 'Friend added.')} />
              <Button label="Decline" variant="ghost"
                onPress={() => act(async () => respondToRequest(rel.id, false))} />
            </>
          ) : !blocked ? (
            <Button label="Send friend request"
              onPress={() => act(async () => sendFriendRequest(myId, profile.id), 'Request sent.')} />
          ) : null}

          {blocked ? (
            <Button label="Unblock" variant="ghost"
              onPress={() => act(async () => unblockUser(myId, profile.id), 'Unblocked.')} />
          ) : (
            <Button label="Block user" variant="danger"
              onPress={() => act(async () => blockUser(myId, profile.id),
                'Blocked. They can no longer request, message or see you.')} />
          )}
          <Button label="Report user" variant="ghost"
            onPress={() => act(
              async () => reportUser(myId, profile.id, 'Reported from profile screen'),
              'Report recorded. Thank you.')} />
        </>
      ) : null}
      <Button label="Back" variant="ghost" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/social')} />
    </Screen>
  );
}
