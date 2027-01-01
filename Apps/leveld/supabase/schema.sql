-- LEVELD Phase 1 database schema.
-- How to use: Supabase dashboard -> SQL Editor -> paste this whole file -> Run.
-- Safe to run once on a fresh project.

create extension if not exists pgcrypto;

-- One row per user, created automatically when they sign up.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  username text unique,
  avatar_url text,
  interests text[] not null default '{}',
  total_xp integer not null default 0,
  current_streak integer not null default 0,
  longest_streak integer not null default 0,
  last_activity_date date,
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text,
  category text not null default 'Other',
  duration_type text not null check (duration_type in ('daily','weekly','monthly','yearly','custom')),
  start_date date not null default current_date,
  deadline date not null,
  difficulty text not null default 'medium' check (difficulty in ('easy','medium','hard','extreme')),
  target_value numeric not null default 1 check (target_value > 0),
  current_progress numeric not null default 0,
  unit text not null default 'times',
  xp_reward integer not null default 0,
  personal_reward text,
  status text not null default 'active' check (status in ('active','paused','completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.goal_progress (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount numeric not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  goal_id uuid references public.goals (id) on delete set null,
  amount integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);

-- A goal can award completion XP only once, ever (anti-exploit).
create unique index if not exists xp_events_one_completion_per_goal
  on public.xp_events (goal_id) where reason = 'goal_completed' and goal_id is not null;

create index if not exists goals_user_deadline_idx on public.goals (user_id, deadline);
create index if not exists goal_progress_user_created_idx on public.goal_progress (user_id, created_at desc);
create index if not exists xp_events_user_created_idx on public.xp_events (user_id, created_at desc);

-- Row Level Security: every user can only ever see and change their own rows.
-- This is what keeps private goals private, even from other logged-in users.
alter table public.profiles enable row level security;
alter table public.goals enable row level security;
alter table public.goal_progress enable row level security;
alter table public.xp_events enable row level security;

create policy "own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "own goals" on public.goals
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own progress" on public.goal_progress
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own xp" on public.xp_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Automatically create a profile row when a new user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Table privileges for logged-in users (RLS above still limits each user
-- to their own rows). Anonymous visitors get no access.
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.goals to authenticated;
grant select, insert, update, delete on public.goal_progress to authenticated;
grant select, insert, update, delete on public.xp_events to authenticated;
