-- LEVELD Phase 4 migration: social profiles, friends, feed, messages,
-- leaderboards, Progress Twin.
-- Run AFTER supabase/schema.sql and supabase/phase2.sql:
-- Supabase dashboard -> SQL Editor -> paste -> Run. Idempotent.
--
-- SECURITY MODEL (read before changing):
-- * profiles/goals/xp_events keep their Phase 1 own-rows-only RLS. Other
--   users NEVER read those tables directly, so emails and private goals
--   cannot leak.
-- * Other users only see data through narrow, opt-in surfaces:
--   - public_profiles VIEW: safe columns only (no email), only for public
--     profiles, accepted friends, or yourself; blocked pairs excluded.
--   - leaderboard() / twin_suggestions() SECURITY DEFINER functions:
--     return only username/country/XP/streak/achievement-count for public
--     (and for twins, opted-in) profiles.
--   - feed_events: visibility snapshot chosen by the author
--     (public/friends/private); RLS re-checks friendship/block/public.
--   - messages: accepted friends only, block + recipient setting enforced
--     in the INSERT policy, not just in the app.
-- * When in doubt, deny: no policy = no access.

-- ---------------------------------------------------------------- profiles
alter table public.profiles
  add column if not exists display_name text,
  add column if not exists bio text,
  add column if not exists country text,
  add column if not exists is_public boolean not null default false,
  add column if not exists achievement_visibility text not null default 'friends'
    check (achievement_visibility in ('public','friends','private')),
  add column if not exists message_privacy text not null default 'friends'
    check (message_privacy in ('friends','nobody')),
  add column if not exists twin_opt_in boolean not null default false;

-- ------------------------------------------------------------- friendships
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> addressee_id)
);
-- One relationship per pair, whichever direction it started.
create unique index if not exists friendships_pair_idx
  on public.friendships (least(requester_id, addressee_id),
                         greatest(requester_id, addressee_id));
create index if not exists friendships_addressee_idx
  on public.friendships (addressee_id, status);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  check (reporter_id <> reported_id)
);

create table if not exists public.feed_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  event_type text not null
    check (event_type in ('goal_completed','achievement','level_up')),
  title text not null,
  detail text,
  visibility text not null default 'friends'
    check (visibility in ('public','friends','private')),
  created_at timestamptz not null default now()
);
create index if not exists feed_events_created_idx
  on public.feed_events (created_at desc);

create table if not exists public.feed_reactions (
  event_id uuid not null references public.feed_events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index if not exists messages_pair_idx
  on public.messages (sender_id, recipient_id, created_at);

-- ------------------------------------------------------------ helper checks
-- SECURITY DEFINER so policies can consult friendships/blocks/profiles
-- without granting users direct reads on those tables. Each returns only
-- a boolean about the pair it is asked about.
create or replace function public.leveld_is_friend(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a))
  );
$$;

create or replace function public.leveld_is_blocked(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.blocks bl
    where (bl.blocker_id = a and bl.blocked_id = b)
       or (bl.blocker_id = b and bl.blocked_id = a)
  );
$$;

revoke all on function public.leveld_is_friend(uuid, uuid) from public;
revoke all on function public.leveld_is_blocked(uuid, uuid) from public;
grant execute on function public.leveld_is_friend(uuid, uuid) to authenticated;
grant execute on function public.leveld_is_blocked(uuid, uuid) to authenticated;

-- ------------------------------------------------------- public profile view
-- Runs with the view owner's rights (security_invoker = false is the
-- default), so it can read profiles/achievements while exposing ONLY the
-- columns listed, and only rows the viewer is allowed to see.
drop view if exists public.public_profiles;
create view public.public_profiles as
select
  p.id,
  p.username,
  p.display_name,
  p.bio,
  p.country,
  p.avatar_url,
  p.interests,
  p.total_xp,
  p.current_streak,
  p.longest_streak,
  p.attributes,
  p.is_public,
  p.twin_opt_in,
  p.created_at,
  (select count(*)::integer from public.user_achievements ua
    where ua.user_id = p.id) as achievements_count
from public.profiles p
where p.username is not null
  and not public.leveld_is_blocked(auth.uid(), p.id)
  and (
    p.id = auth.uid()
    or p.is_public
    or public.leveld_is_friend(auth.uid(), p.id)
  );

revoke all on public.public_profiles from public, anon;
grant select on public.public_profiles to authenticated;

-- --------------------------------------------------------------------- RLS
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.feed_events enable row level security;
alter table public.feed_reactions enable row level security;
alter table public.messages enable row level security;

-- Friendships: participants see the row. You may only REQUEST a public
-- profile (private users can send requests, not receive them), never a
-- blocked pair. Only the addressee may accept/decline. Either side may
-- delete (cancel / decline-by-removal / unfriend).
drop policy if exists "friendships select" on public.friendships;
create policy "friendships select" on public.friendships for select
  using (auth.uid() in (requester_id, addressee_id));
drop policy if exists "friendships insert" on public.friendships;
create policy "friendships insert" on public.friendships for insert
  with check (
    auth.uid() = requester_id
    and status = 'pending'
    and not public.leveld_is_blocked(requester_id, addressee_id)
    and exists (select 1 from public.profiles p
                where p.id = addressee_id and p.is_public)
  );
drop policy if exists "friendships update" on public.friendships;
create policy "friendships update" on public.friendships for update
  using (auth.uid() = addressee_id and status = 'pending')
  with check (auth.uid() = addressee_id and status in ('accepted','declined'));
drop policy if exists "friendships delete" on public.friendships;
create policy "friendships delete" on public.friendships for delete
  using (auth.uid() in (requester_id, addressee_id));

-- Blocks: only the blocker manages/sees their own block list.
drop policy if exists "own blocks" on public.blocks;
create policy "own blocks" on public.blocks for all
  using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);

-- Reports: you can file one and see your own; nobody else reads them here.
drop policy if exists "reports insert" on public.reports;
create policy "reports insert" on public.reports for insert
  with check (auth.uid() = reporter_id);
drop policy if exists "reports select" on public.reports;
create policy "reports select" on public.reports for select
  using (auth.uid() = reporter_id);

-- Feed: author always; 'public' events only while the author profile is
-- public; 'friends' events only for accepted friends; blocked pairs never.
drop policy if exists "feed select" on public.feed_events;
create policy "feed select" on public.feed_events for select
  using (
    auth.uid() = user_id
    or (
      not public.leveld_is_blocked(auth.uid(), user_id)
      and (
        (visibility = 'public' and exists (
          select 1 from public.profiles p where p.id = user_id and p.is_public))
        or (visibility = 'friends'
            and public.leveld_is_friend(auth.uid(), user_id))
      )
    )
  );
drop policy if exists "feed insert" on public.feed_events;
create policy "feed insert" on public.feed_events for insert
  with check (auth.uid() = user_id);
drop policy if exists "feed delete" on public.feed_events;
create policy "feed delete" on public.feed_events for delete
  using (auth.uid() = user_id);

-- Reactions: visible/insertable only if the event itself is visible to you
-- (the subquery is itself filtered by feed_events RLS).
drop policy if exists "reactions select" on public.feed_reactions;
create policy "reactions select" on public.feed_reactions for select
  using (exists (select 1 from public.feed_events e where e.id = event_id));
drop policy if exists "reactions insert" on public.feed_reactions;
create policy "reactions insert" on public.feed_reactions for insert
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.feed_events e where e.id = event_id)
  );
drop policy if exists "reactions delete" on public.feed_reactions;
create policy "reactions delete" on public.feed_reactions for delete
  using (auth.uid() = user_id);

-- Messages: participants read; sending requires accepted friendship, no
-- block either way, and the recipient allows friend messages. Recipient
-- may update only read_at (column grant below).
drop policy if exists "messages select" on public.messages;
create policy "messages select" on public.messages for select
  using (auth.uid() in (sender_id, recipient_id));
drop policy if exists "messages insert" on public.messages;
create policy "messages insert" on public.messages for insert
  with check (
    auth.uid() = sender_id
    and public.leveld_is_friend(sender_id, recipient_id)
    and not public.leveld_is_blocked(sender_id, recipient_id)
    and exists (select 1 from public.profiles p
                where p.id = recipient_id and p.message_privacy = 'friends')
  );
drop policy if exists "messages update read" on public.messages;
create policy "messages update read" on public.messages for update
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

-- ------------------------------------------------------------------ grants
grant select, insert, update, delete on public.friendships to authenticated;
grant select, insert, delete on public.blocks to authenticated;
grant select, insert on public.reports to authenticated;
grant select, insert, delete on public.feed_events to authenticated;
grant select, insert, delete on public.feed_reactions to authenticated;
grant select, insert on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;
-- Friendships: status/responded_at are the only updatable columns.
revoke update on public.friendships from authenticated;
grant update (status, responded_at) on public.friendships to authenticated;

-- ------------------------------------------------------------- leaderboards
-- Aggregates xp_events (own-rows RLS) inside a definer function and
-- returns ONLY public profiles' username/country/totals. Friends scope =
-- you + accepted friends, still only those who chose a public profile
-- (plus yourself), so going private removes you from every board.
create or replace function public.leveld_leaderboard(
  p_scope text, p_period text, p_category text, p_country text default null
)
returns table (
  user_id uuid, username text, display_name text, country text,
  total_xp integer, period_xp integer, current_streak integer,
  achievements_count integer, is_self boolean
)
language sql stable security definer set search_path = public
as $$
  with bounds as (
    select case p_period
      when 'weekly' then now() - interval '7 days'
      when 'monthly' then now() - interval '30 days'
      else '-infinity'::timestamptz end as since
  ),
  rows_ as (
    select
      p.id, p.username, p.display_name, p.country, p.total_xp,
      coalesce((select sum(x.amount)::integer from public.xp_events x, bounds b
                where x.user_id = p.id and x.created_at >= b.since), 0) as period_xp,
      p.current_streak,
      (select count(*)::integer from public.user_achievements ua, bounds b
        where ua.user_id = p.id and ua.unlocked_at >= b.since) as achievements_count,
      (p.id = auth.uid()) as is_self
    from public.profiles p
    where p.username is not null
      and (p.is_public or p.id = auth.uid())
      and not public.leveld_is_blocked(auth.uid(), p.id)
      and (p_scope <> 'country'
           or (p_country is not null and lower(p.country) = lower(p_country)))
      and (p_scope <> 'friends'
           or p.id = auth.uid()
           or public.leveld_is_friend(auth.uid(), p.id))
  )
  select * from rows_
  order by
    case when p_category = 'achievements' then achievements_count
         when p_category = 'consistency' then current_streak
         else period_xp end desc,
    total_xp desc, username asc
  limit 50;
$$;

revoke all on function public.leveld_leaderboard(text, text, text, text) from public, anon;
grant execute on function public.leveld_leaderboard(text, text, text, text) to authenticated;

-- ------------------------------------------------------------ Progress Twin
-- Only public + explicitly opted-in profiles; excludes self, existing
-- friends, pending pairs and blocked pairs. Compatibility is computed in
-- the app from the shared interests returned here.
create or replace function public.leveld_twin_suggestions()
returns table (
  user_id uuid, username text, display_name text, country text,
  interests text[], total_xp integer, current_streak integer,
  achievements_count integer
)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, p.display_name, p.country, p.interests,
         p.total_xp, p.current_streak,
         (select count(*)::integer from public.user_achievements ua
           where ua.user_id = p.id)
  from public.profiles p
  where p.username is not null
    and p.is_public and p.twin_opt_in
    and p.id <> auth.uid()
    and not public.leveld_is_blocked(auth.uid(), p.id)
    and not exists (
      select 1 from public.friendships f
      where (f.requester_id = auth.uid() and f.addressee_id = p.id)
         or (f.requester_id = p.id and f.addressee_id = auth.uid())
    )
  limit 50;
$$;

revoke all on function public.leveld_twin_suggestions() from public, anon;
grant execute on function public.leveld_twin_suggestions() to authenticated;
