# LEVELD — Architecture decisions (Phase 1)

## Stack choices and why

- **React Native + Expo + TypeScript** — one codebase runs on Android and
  iOS. Expo removes most native build pain for a beginner: the app runs on a
  real phone via Expo Go with a QR code, and later EAS Build produces store
  builds. TypeScript catches whole classes of bugs before the app runs.
- **Expo Router** — file-based navigation: `app/(tabs)/goals.tsx` *is* the
  Goals tab. Easy to reason about, and deep links (e.g. password reset)
  come naturally.
- **Supabase (PostgreSQL + Auth)** — gives email auth, a real relational
  database, and Row Level Security in one free tier, with no server for
  Muhammad to maintain. The same database later powers friends,
  leaderboards and Progress Twin (Phases 4–5) with realtime subscriptions.
- **No state-management library yet** — one `AuthProvider` context plus
  screen-local state is enough for Phase 1. Adding Redux/Zustand now would
  be complexity without benefit; revisit when social feeds arrive.

## Layering

`app/` screens → `src/services/` (all Supabase queries) → Supabase.
Pure rules live in `src/lib/` (`xp.ts` has no imports from React or
Supabase, so it is trivially testable). Screens never build queries
directly, so changing the backend later touches one folder.

## Data model

- `profiles` — one row per user (created by a trigger on signup):
  username, interests[], total_xp, streaks, onboarded flag.
- `goals` — title, category, duration_type, dates, difficulty,
  target/current progress + unit, xp_reward (promised at creation),
  personal_reward, status (active/paused/completed).
- `goal_progress` — append-only log of every progress entry; powers
  streaks, the 7-day activity bars, and later analytics/calendar.
- `xp_events` — append-only XP ledger. `profiles.total_xp` is a cached
  sum for fast dashboard reads; the ledger is the source of truth and the
  XP history screen.

## Privacy and security

Row Level Security is enabled on every table with "own rows only"
policies (`auth.uid() = user_id`). Even though the anon key ships inside
the app, a logged-in user physically cannot read another user's goals.
Social features in Phase 4 will add *separate, opt-in* public policies —
private goals are never exposed by default.

## XP system and anti-exploit

- Promised XP = difficulty base (10/25/50/100) × √duration-days, so longer
  goals pay more but sub-linearly.
- Level curve: XP from level L to L+1 = 100·L^1.5, so early levels come
  fast (motivation) and later levels mean something.
- Anti-exploit: (1) an ambitious goal completed within 30 minutes of
  creation earns 10%; (2) promised XP per goal and total XP per day are
  both capped at 500; (3) a partial unique index
  on `xp_events(goal_id)` makes double-awarding impossible at the database
  level, not just in app code.
- Known limit: a determined user can still lie about completing a daily
  easy goal — that is inherent to self-reported goals. The design makes
  farming slow and pointless rather than pretending it can be prevented.

## Honest limitations of Phase 1

- Auth/data need Muhammad's own Supabase project configured in `.env`;
  until then the app shows a setup notice and login is disabled.
- Password-reset emails link to `leveld://reset-password`; finishing the
  reset flow inside the app (handling the deep link) is a small follow-up.
- Avatar upload, sub-tasks, notifications and all Phase 2–5 features are
  absent by design, and the UI says so where relevant instead of showing
  dead buttons.
- The project was scaffolded without running Expo (no device/simulator in
  the authoring environment); JSON configs were validated and the code was
  reviewed, but the first `npm install && npx expo start` on Muhammad's
  machine is the real first run.
