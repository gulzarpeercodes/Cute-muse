import React, { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import {
  getLeaderboard, getTwinSuggestions, listFeed, listFriendships,
  removeFriendship, respondToRequest, searchPublicProfiles,
  sendFriendRequest, toggleReaction, unreadMessageCount,
  type FriendState, type LeaderboardCategory, type LeaderboardPeriod,
  type LeaderboardScope,
} from '../../src/services/social';
import { levelFromXp } from '../../src/lib/xp';
import {
  BackButton, Button, Chip, EmptyState, ErrorText, Screen, Subtitle, TextField, Title,
} from '../../src/components/ui';
import { radius, spacing, useColors } from '../../src/theme';
import type {
  FeedEvent, LeaderboardRow, PublicProfile, TwinSuggestion,
} from '../../src/types';

type Segment = 'feed' | 'friends' | 'leaderboards' | 'twin';

function Card({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{
      borderWidth: 1, borderColor: c.border, borderRadius: radius.md,
      padding: spacing.md, gap: 6, backgroundColor: c.surface,
    }}>{children}</View>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{children}</View>;
}

export default function Social() {
  const c = useColors();
  const router = useRouter();
  const { session, profile } = useAuth();
  const [segment, setSegment] = useState<Segment>('feed');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [feed, setFeed] = useState<FeedEvent[]>([]);
  const [friendState, setFriendState] = useState<FriendState | null>(null);
  const [unread, setUnread] = useState(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [scope, setScope] = useState<LeaderboardScope>('global');
  const [period, setPeriod] = useState<LeaderboardPeriod>('weekly');
  const [category, setCategory] = useState<LeaderboardCategory>('xp');
  const [board, setBoard] = useState<LeaderboardRow[]>([]);
  const [twins, setTwins] = useState<TwinSuggestion[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const myId = session?.user.id;

  const load = useCallback(async () => {
    if (!myId || !profile) return;
    setLoading(true); setError(null);
    try {
      const [f, friends, unreadCount, twinsList] = await Promise.all([
        listFeed(myId), listFriendships(myId),
        unreadMessageCount(myId), getTwinSuggestions(profile),
      ]);
      setFeed(f); setFriendState(friends); setUnread(unreadCount); setTwins(twinsList);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load social data.');
    } finally { setLoading(false); }
  }, [myId, profile]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const loadBoard = useCallback(async () => {
    try {
      setBoard(await getLeaderboard(scope, period, category, profile?.country ?? null));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load leaderboard.');
    }
  }, [scope, period, category, profile]);

  useFocusEffect(useCallback(() => {
    if (segment === 'leaderboards') loadBoard();
  }, [segment, loadBoard]));

  async function act(fn: () => Promise<void>, done?: string) {
    setError(null); setNotice(null);
    try { await fn(); if (done) setNotice(done); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
  }

  async function onSearch() {
    setError(null);
    try { setResults(await searchPublicProfiles(query)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Search failed.'); }
  }

  const openUser = (username: string) =>
    router.push({ pathname: '/user/[username]', params: { username } });

  return (
    <Screen>
      <BackButton label="Back to profile" fallback="/(tabs)/profile" />
      <Title>Social</Title>
      <Subtitle>
        {profile?.is_public
          ? 'Your profile is public.'
          : 'Your profile is private — only friends can see it. Change this in Profile.'}
        {unread > 0 ? ` ${unread} unread message${unread === 1 ? '' : 's'}.` : ''}
      </Subtitle>
      <Row>
        {(['feed', 'friends', 'leaderboards', 'twin'] as Segment[]).map((s) => (
          <Chip key={s} label={s === 'twin' ? 'Progress Twin' : s[0].toUpperCase() + s.slice(1)}
            selected={segment === s} onPress={() => setSegment(s)} />
        ))}
      </Row>
      <ErrorText message={error} />
      {notice ? <Subtitle>{notice}</Subtitle> : null}
      {loading ? <Subtitle>Loading…</Subtitle> : null}

      {segment === 'feed' && !loading && (
        feed.length === 0
          ? <EmptyState title="No activity yet"
              body="When you or your friends complete goals, unlock achievements or level up, it appears here — at the visibility each person chose." />
          : feed.map((e) => (
            <Card key={e.id}>
              <Pressable onPress={() => e.username && openUser(e.username)}>
                <Text style={{ color: c.text, fontWeight: '700' }}>
                  {e.username ?? 'Someone'} · {e.title}
                </Text>
              </Pressable>
              {e.detail ? <Text style={{ color: c.muted }}>{e.detail}</Text> : null}
              <Text style={{ color: c.muted, fontSize: 12 }}>
                {new Date(e.created_at).toLocaleDateString()} · {e.visibility}
              </Text>
              <Button
                label={`${e.reacted_by_me ? '♥' : '♡'} ${e.reaction_count ?? 0}`}
                variant="ghost"
                onPress={() => myId && act(async () => toggleReaction(myId, e))}
              />
            </Card>
          ))
      )}

      {segment === 'friends' && !loading && (
        <>
          <TextField label="Find people by username" value={query}
            onChangeText={setQuery} autoCapitalize="none" placeholder="e.g. muhammad" />
          <Button label="Search public profiles" onPress={onSearch} />
          {results.map((p) => (
            <Card key={p.id}>
              <Pressable onPress={() => openUser(p.username)}>
                <Text style={{ color: c.text, fontWeight: '700' }}>
                  {p.display_name ?? p.username} · @{p.username}
                </Text>
              </Pressable>
              <Text style={{ color: c.muted }}>
                Level {levelFromXp(p.total_xp).level} · {p.total_xp} XP · {p.current_streak}-day streak
              </Text>
              {p.id !== myId ? (
                <Button label="Send friend request" variant="ghost"
                  onPress={() => myId && act(
                    async () => sendFriendRequest(myId, p.id), 'Request sent.')} />
              ) : null}
            </Card>
          ))}

          {(friendState?.incoming.length ?? 0) > 0 ? <Subtitle>Requests for you</Subtitle> : null}
          {friendState?.incoming.map(({ friendship, profile: p }) => (
            <Card key={friendship.id}>
              <Text style={{ color: c.text, fontWeight: '700' }}>
                @{p?.username ?? 'unknown'} wants to connect
              </Text>
              <Row>
                <Chip label="Accept" selected={false}
                  onPress={() => act(async () => respondToRequest(friendship.id, true), 'Friend added.')} />
                <Chip label="Decline" selected={false}
                  onPress={() => act(async () => respondToRequest(friendship.id, false))} />
              </Row>
            </Card>
          ))}

          {(friendState?.outgoing.length ?? 0) > 0 ? <Subtitle>Requests you sent</Subtitle> : null}
          {friendState?.outgoing.map(({ friendship, profile: p }) => (
            <Card key={friendship.id}>
              <Text style={{ color: c.text }}>@{p?.username ?? 'unknown'} · pending</Text>
              <Button label="Cancel request" variant="ghost"
                onPress={() => act(async () => removeFriendship(friendship.id))} />
            </Card>
          ))}

          <Subtitle>Your friends</Subtitle>
          {(friendState?.friends.length ?? 0) === 0
            ? <EmptyState title="No friends yet"
                body="Search for a public profile above, or find your Progress Twin." />
            : friendState?.friends.map((p) => (
              <Card key={p.id}>
                <Pressable onPress={() => openUser(p.username)}>
                  <Text style={{ color: c.text, fontWeight: '700' }}>
                    {p.display_name ?? p.username} · @{p.username}
                  </Text>
                </Pressable>
                <Text style={{ color: c.muted }}>
                  Level {levelFromXp(p.total_xp).level} · {p.total_xp} XP · {p.current_streak}-day streak
                </Text>
                <Button label="Message" variant="ghost"
                  onPress={() => router.push({
                    pathname: '/messages/[userId]',
                    params: { userId: p.id, username: p.username },
                  })} />
              </Card>
            ))}
        </>
      )}

      {segment === 'leaderboards' && (
        <>
          <Row>
            {(['global', 'country', 'friends'] as LeaderboardScope[]).map((s) => (
              <Chip key={s} label={s[0].toUpperCase() + s.slice(1)}
                selected={scope === s} onPress={() => setScope(s)} />
            ))}
          </Row>
          <Row>
            {([['weekly', 'Weekly'], ['monthly', 'Monthly (season)'], ['all_time', 'All time']] as [LeaderboardPeriod, string][]).map(([v, label]) => (
              <Chip key={v} label={label} selected={period === v} onPress={() => setPeriod(v)} />
            ))}
          </Row>
          <Row>
            {([['xp', 'Most XP'], ['achievements', 'Achievements'], ['consistency', 'Most consistent']] as [LeaderboardCategory, string][]).map(([v, label]) => (
              <Chip key={v} label={label} selected={category === v} onPress={() => setCategory(v)} />
            ))}
          </Row>
          {scope === 'country' && !profile?.country ? (
            <EmptyState title="Set your country first"
              body="Add your country in Profile to see your country leaderboard." />
          ) : board.length === 0 ? (
            <EmptyState title="Nobody here yet"
              body="Only public profiles appear on leaderboards. Make yours public in Profile to join." />
          ) : board.map((r, i) => (
            <Card key={r.user_id}>
              <Pressable onPress={() => openUser(r.username)}>
                <Text style={{ color: c.text, fontWeight: '700' }}>
                  {i + 1}. @{r.username}{r.is_self ? ' (you)' : ''}
                </Text>
              </Pressable>
              <Text style={{ color: c.muted }}>
                Level {levelFromXp(r.total_xp).level} · {r.period_xp} XP this period ·{' '}
                {r.achievements_count} achievements · {r.current_streak}-day streak
                {r.country ? ` · ${r.country}` : ''}
              </Text>
            </Card>
          ))}
        </>
      )}

      {segment === 'twin' && !loading && (
        !profile?.twin_opt_in ? (
          <EmptyState title="Progress Twin is off"
            body="Turn on Progress Twin in Profile (your profile must be public) to be matched with people chasing similar goals. You can leave matching any time." />
        ) : twins.length === 0 ? (
          <EmptyState title="No twins yet"
            body="No other opted-in public profiles match right now. As more people join LEVELD and opt in, suggestions appear here." />
        ) : twins.map((t) => (
          <Card key={t.user_id}>
            <Pressable onPress={() => openUser(t.username)}>
              <Text style={{ color: c.text, fontWeight: '700' }}>
                @{t.username} · {t.compatibility}% compatible
              </Text>
            </Pressable>
            <Text style={{ color: c.muted }}>
              Level {levelFromXp(t.total_xp).level} · {t.current_streak}-day streak
              {t.country ? ` · ${t.country}` : ''}
            </Text>
            {t.shared_interests.length > 0 ? (
              <Text style={{ color: c.muted }}>
                Shared: {t.shared_interests.join(', ')}
              </Text>
            ) : null}
            <Button label="Connect" variant="ghost"
              onPress={() => myId && act(
                async () => sendFriendRequest(myId, t.user_id), 'Request sent.')} />
          </Card>
        ))
      )}
    </Screen>
  );
}
