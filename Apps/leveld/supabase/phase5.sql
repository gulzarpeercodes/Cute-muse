-- LEVELD Phase 5 migration: challenges & boss battles.
-- Run AFTER schema.sql, phase2.sql and phase4.sql:
-- Supabase dashboard -> SQL Editor -> paste -> Run. Idempotent.
-- Coach and Year Wrapped need no tables (computed from your real data).
--
-- Privacy: user_challenges and challenge_checkins are own-rows-only (RLS),
-- exactly like goals. Other users never see your challenges; a boss defeat
-- only reaches the feed at the visibility you chose in Profile.

create table if not exists public.user_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  template_key text not null,
  title text not null,
  category text not null default 'Other',
  kind text not null default 'challenge' check (kind in ('challenge','boss')),
  duration_days integer not null check (duration_days > 0),
  daily_target numeric not null check (daily_target > 0),
  unit text not null default 'times',
  xp_reward integer not null default 0 check (xp_reward >= 0),
  personal_reward text,
  boss_name text,
  boss_hp_max integer check (boss_hp_max is null or boss_hp_max > 0),
  started_on date not null default current_date,
  ends_on date not null,
  status text not null default 'active'
    check (status in ('active','completed','abandoned')),
  completed_at timestamptz,
  reward_claimed_at timestamptz,
  created_at timestamptz not null default now()
);
-- One active attempt per template per user.
create unique index if not exists user_challenges_one_active
  on public.user_challenges (user_id, template_key) where status = 'active';
create index if not exists user_challenges_user_idx
  on public.user_challenges (user_id, status, ends_on);

create table if not exists public.challenge_checkins (
  id uuid primary key default gen_random_uuid(),
  user_challenge_id uuid not null
    references public.user_challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  checkin_date date not null default current_date,
  amount numeric not null check (amount > 0),
  damage integer not null default 0 check (damage >= 0),
  created_at timestamptz not null default now(),
  unique (user_challenge_id, checkin_date)
);
create index if not exists challenge_checkins_user_idx
  on public.challenge_checkins (user_id, checkin_date desc);

alter table public.user_challenges enable row level security;
alter table public.challenge_checkins enable row level security;

drop policy if exists "own challenges" on public.user_challenges;
create policy "own challenges" on public.user_challenges
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own checkins" on public.challenge_checkins;
create policy "own checkins" on public.challenge_checkins
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update, delete on public.user_challenges to authenticated;
grant select, insert, update, delete on public.challenge_checkins to authenticated;

-- Challenge XP: link xp_events to the challenge and award completion XP
-- only once per challenge, ever (same anti-exploit rule as goals).
alter table public.xp_events
  add column if not exists user_challenge_id uuid
    references public.user_challenges (id) on delete set null;
create unique index if not exists xp_events_one_completion_per_challenge
  on public.xp_events (user_challenge_id)
  where reason in ('challenge_completed','boss_defeated')
    and user_challenge_id is not null;

-- Allow challenge/boss events in the Phase 4 feed (visibility still applies).
do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'feed_events') then
    alter table public.feed_events
      drop constraint if exists feed_events_event_type_check;
    alter table public.feed_events
      add constraint feed_events_event_type_check
      check (event_type in ('goal_completed','achievement','level_up',
                            'challenge_completed','boss_defeated'));
  end if;
end $$;
