-- LEVELD Phase 2 migration.
-- Run AFTER supabase/schema.sql: Supabase dashboard -> SQL Editor -> paste -> Run.
-- Safe to run once; statements are idempotent where possible.

-- Attribute points per user, e.g. {"strength": 12, "knowledge": 4}.
alter table public.profiles
  add column if not exists attributes jsonb not null default '{}'::jsonb;

-- When the user claimed the personal reward attached to a goal.
alter table public.goals
  add column if not exists reward_claimed_at timestamptz;

-- One row per unlocked achievement. Definitions live in the app
-- (src/lib/achievements.ts); this table only records unlocks.
create table if not exists public.user_achievements (
  user_id uuid not null references public.profiles (id) on delete cascade,
  achievement_key text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, achievement_key)
);

alter table public.user_achievements enable row level security;

drop policy if exists "own achievements" on public.user_achievements;
create policy "own achievements" on public.user_achievements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update, delete on public.user_achievements to authenticated;
