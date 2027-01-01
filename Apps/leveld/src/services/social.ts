import { supabase } from '../lib/supabase';
import { levelFromXp } from '../lib/xp';
import type {
  FeedEvent, Friendship, LeaderboardRow, Message, Profile, PublicProfile,
  TwinSuggestion, Visibility,
} from '../types';

// Phase 4 tables only exist after supabase/phase4.sql is run. Screens show
// a setup notice for that case; background feed writes simply no-op.
export function isMissingPhase4(error: { message?: string } | null): boolean {
  const m = error?.message ?? '';
  return m.includes('friendships') || m.includes('feed_events')
    || m.includes('public_profiles') || m.includes('leveld_leaderboard')
    || m.includes('leveld_twin') || m.includes('messages')
    || m.includes('is_public') || m.includes('schema cache');
}

export const PHASE4_SETUP_MESSAGE =
  'Social features need the Phase 4 database update. Run supabase/phase4.sql in Supabase (after phase2.sql), then come back.';

function guard(error: { message?: string } | null): void {
  if (!error) return;
  if (isMissingPhase4(error)) throw new Error(PHASE4_SETUP_MESSAGE);
  throw error;
}

// ------------------------------------------------------------------ profiles
export async function searchPublicProfiles(query: string): Promise<PublicProfile[]> {
  const q = query.trim().replace(/[%_,()]/g, '');
  if (q.length < 2) return [];
  const { data, error } = await supabase.from('public_profiles').select('*')
    .eq('is_public', true).ilike('username', `%${q}%`).limit(20);
  guard(error);
  return (data ?? []) as PublicProfile[];
}

export async function getPublicProfile(username: string): Promise<PublicProfile | null> {
  const { data, error } = await supabase.from('public_profiles').select('*')
    .ilike('username', username.trim()).maybeSingle();
  guard(error);
  return data as PublicProfile | null;
}

export async function getPublicProfileById(id: string): Promise<PublicProfile | null> {
  const { data, error } = await supabase.from('public_profiles').select('*')
    .eq('id', id).maybeSingle();
  guard(error);
  return data as PublicProfile | null;
}

// ------------------------------------------------------------------- friends
export interface FriendState {
  friends: PublicProfile[];
  incoming: { friendship: Friendship; profile: PublicProfile | null }[];
  outgoing: { friendship: Friendship; profile: PublicProfile | null }[];
}

export async function listFriendships(myId: string): Promise<FriendState> {
  const { data, error } = await supabase.from('friendships').select('*')
    .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`)
    .order('created_at', { ascending: false });
  guard(error);
  const rows = (data ?? []) as Friendship[];
  const otherIds = [...new Set(rows.map((f) =>
    f.requester_id === myId ? f.addressee_id : f.requester_id))];
  const profiles = new Map<string, PublicProfile>();
  if (otherIds.length > 0) {
    const { data: profs, error: profError } = await supabase
      .from('public_profiles').select('*').in('id', otherIds);
    guard(profError);
    for (const p of (profs ?? []) as PublicProfile[]) profiles.set(p.id, p);
  }
  const other = (f: Friendship) =>
    profiles.get(f.requester_id === myId ? f.addressee_id : f.requester_id) ?? null;
  return {
    friends: rows.filter((f) => f.status === 'accepted')
      .map(other).filter((p): p is PublicProfile => p !== null),
    incoming: rows.filter((f) => f.status === 'pending' && f.addressee_id === myId)
      .map((friendship) => ({ friendship, profile: other(friendship) })),
    outgoing: rows.filter((f) => f.status === 'pending' && f.requester_id === myId)
      .map((friendship) => ({ friendship, profile: other(friendship) })),
  };
}

export async function relationshipWith(
  myId: string, otherId: string,
): Promise<Friendship | null> {
  const { data, error } = await supabase.from('friendships').select('*')
    .or(`and(requester_id.eq.${myId},addressee_id.eq.${otherId}),and(requester_id.eq.${otherId},addressee_id.eq.${myId})`)
    .maybeSingle();
  guard(error);
  return data as Friendship | null;
}

export async function sendFriendRequest(myId: string, otherId: string): Promise<void> {
  const { error } = await supabase.from('friendships')
    .insert({ requester_id: myId, addressee_id: otherId, status: 'pending' });
  if (error) {
    if (isMissingPhase4(error)) throw new Error(PHASE4_SETUP_MESSAGE);
    if (error.message.includes('duplicate') || error.message.includes('unique')) {
      throw new Error('A request or friendship already exists with this user.');
    }
    throw new Error('Could not send request. Their profile may be private, or one of you has blocked the other.');
  }
}

export async function respondToRequest(id: string, accept: boolean): Promise<void> {
  const { error } = await supabase.from('friendships')
    .update({ status: accept ? 'accepted' : 'declined', responded_at: new Date().toISOString() })
    .eq('id', id);
  guard(error);
}

export async function removeFriendship(id: string): Promise<void> {
  const { error } = await supabase.from('friendships').delete().eq('id', id);
  guard(error);
}

export async function blockUser(myId: string, otherId: string): Promise<void> {
  const { error } = await supabase.from('blocks')
    .insert({ blocker_id: myId, blocked_id: otherId });
  guard(error);
  // Also drop any friendship/request between the pair.
  const rel = await relationshipWith(myId, otherId).catch(() => null);
  if (rel) await removeFriendship(rel.id).catch(() => undefined);
}

export async function unblockUser(myId: string, otherId: string): Promise<void> {
  const { error } = await supabase.from('blocks').delete()
    .eq('blocker_id', myId).eq('blocked_id', otherId);
  guard(error);
}

export async function listBlocked(myId: string): Promise<string[]> {
  const { data, error } = await supabase.from('blocks')
    .select('blocked_id').eq('blocker_id', myId);
  guard(error);
  return (data ?? []).map((r) => r.blocked_id as string);
}

export async function reportUser(
  myId: string, otherId: string, reason: string,
): Promise<void> {
  const { error } = await supabase.from('reports')
    .insert({ reporter_id: myId, reported_id: otherId, reason: reason.trim() || 'Reported from app' });
  guard(error);
}

// ---------------------------------------------------------------------- feed
// Called from goal completion / achievement unlock. Visibility is the
// author's own setting; failures (including phase4.sql not run yet) never
// block the underlying action.
export async function createFeedEvent(
  profile: Profile,
  eventType: FeedEvent['event_type'],
  title: string,
  detail?: string,
): Promise<void> {
  const visibility: Visibility = profile.achievement_visibility ?? 'friends';
  if (visibility === 'private') return;
  try {
    await supabase.from('feed_events').insert({
      user_id: profile.id, event_type: eventType, title,
      detail: detail ?? null, visibility,
    });
  } catch { /* social is best-effort; the goal/XP already saved */ }
}

export async function listFeed(myId: string): Promise<FeedEvent[]> {
  const { data, error } = await supabase.from('feed_events').select('*')
    .order('created_at', { ascending: false }).limit(50);
  guard(error);
  const events = (data ?? []) as FeedEvent[];
  if (events.length === 0) return events;
  const authorIds = [...new Set(events.map((e) => e.user_id))];
  const [{ data: profs }, { data: reactions }] = await Promise.all([
    supabase.from('public_profiles').select('id, username').in('id', authorIds),
    supabase.from('feed_reactions').select('event_id, user_id')
      .in('event_id', events.map((e) => e.id)),
  ]);
  const names = new Map((profs ?? []).map((p) => [p.id as string, p.username as string]));
  return events.map((e) => {
    const rs = (reactions ?? []).filter((r) => r.event_id === e.id);
    return {
      ...e,
      username: names.get(e.user_id) ?? null,
      reaction_count: rs.length,
      reacted_by_me: rs.some((r) => r.user_id === myId),
    };
  });
}

export async function toggleReaction(
  myId: string, event: FeedEvent,
): Promise<void> {
  if (event.reacted_by_me) {
    const { error } = await supabase.from('feed_reactions').delete()
      .eq('event_id', event.id).eq('user_id', myId);
    guard(error);
  } else {
    const { error } = await supabase.from('feed_reactions')
      .insert({ event_id: event.id, user_id: myId });
    guard(error);
  }
}

// ------------------------------------------------------------------ messages
export async function listMessages(myId: string, otherId: string): Promise<Message[]> {
  const { data, error } = await supabase.from('messages').select('*')
    .or(`and(sender_id.eq.${myId},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${myId})`)
    .order('created_at', { ascending: true }).limit(200);
  guard(error);
  return (data ?? []) as Message[];
}

export async function sendMessage(
  myId: string, otherId: string, body: string,
): Promise<Message> {
  const { data, error } = await supabase.from('messages')
    .insert({ sender_id: myId, recipient_id: otherId, body: body.trim() })
    .select().single();
  if (error) {
    if (isMissingPhase4(error)) throw new Error(PHASE4_SETUP_MESSAGE);
    throw new Error('Message not sent. You can only message accepted friends who allow messages.');
  }
  return data as Message;
}

export async function markMessagesRead(myId: string, otherId: string): Promise<void> {
  await supabase.from('messages')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient_id', myId).eq('sender_id', otherId).is('read_at', null);
}

export async function unreadMessageCount(myId: string): Promise<number> {
  const { count, error } = await supabase.from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', myId).is('read_at', null);
  if (error) return 0;
  return count ?? 0;
}

// --------------------------------------------------------------- leaderboards
export type LeaderboardScope = 'global' | 'country' | 'friends';
export type LeaderboardPeriod = 'weekly' | 'monthly' | 'all_time';
export type LeaderboardCategory = 'xp' | 'achievements' | 'consistency';

export async function getLeaderboard(
  scope: LeaderboardScope, period: LeaderboardPeriod,
  category: LeaderboardCategory, country: string | null,
): Promise<LeaderboardRow[]> {
  const { data, error } = await supabase.rpc('leveld_leaderboard', {
    p_scope: scope, p_period: period, p_category: category,
    p_country: country,
  });
  guard(error);
  return (data ?? []) as LeaderboardRow[];
}

// ------------------------------------------------------------- Progress Twin
export async function getTwinSuggestions(profile: Profile): Promise<TwinSuggestion[]> {
  const { data, error } = await supabase.rpc('leveld_twin_suggestions');
  guard(error);
  const myInterests = new Set(profile.interests ?? []);
  const myLevel = levelFromXp(profile.total_xp).level;
  const rows = (data ?? []) as Omit<TwinSuggestion, 'compatibility' | 'shared_interests'>[];
  return rows.map((r) => {
    const shared = (r.interests ?? []).filter((i) => myInterests.has(i));
    const union = new Set([...myInterests, ...(r.interests ?? [])]).size || 1;
    const interestScore = shared.length / union; // Jaccard similarity
    const levelGap = Math.abs(levelFromXp(r.total_xp).level - myLevel);
    const levelScore = 1 / (1 + levelGap / 3);
    const streakScore = 1 / (1 + Math.abs(r.current_streak - profile.current_streak) / 7);
    const compatibility = Math.round(
      100 * (0.6 * interestScore + 0.25 * levelScore + 0.15 * streakScore),
    );
    return { ...r, shared_interests: shared, compatibility };
  }).sort((a, b) => b.compatibility - a.compatibility);
}
