# LEVELD — Architecture decisions (Phases 1–3)

## Stack choices and why

- **React Native + Expo + TypeScript** — one codebase runs on Android and
  iOS. Expo removes most native build pain for a beginner: the app runs on a
  real phone via Expo Go with a QR code, and later EAS Build produces store
  builds. TypeScript catches whole classes of bugs before the app runs.
- **Expo Router** — file-based navigation: `app/tabs/goals.tsx` *is* the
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


## Phase 2 additions

- **Attributes** live as a `jsonb` map on `profiles` (`attributes`), updated
  by `services/progression.ts` using the pure mapping in
  `lib/attributes.ts`. JSONB avoids six near-empty columns and lets new
  attributes be added without a migration; the app normalises missing keys
  to 0.
- **Achievements** are defined in code (`lib/achievements.ts`) and only
  unlocks are stored (`user_achievements`, primary key user+key, own-rows
  RLS). Definitions in code means titles/descriptions can evolve without
  data migrations; evaluation runs after goal completion, progress logging
  and reward claiming, from real stats (completed goals, progress entries,
  streaks, level, XP, category counts, claimed rewards).
- **Rewards** are not a separate table: they derive from each goal's
  `personal_reward` plus `status` and the new `reward_claimed_at`
  timestamp. One source of truth, no sync bugs.
- **Graceful degradation:** if `supabase/phase2.sql` has not been run yet,
  Phase 2 reads return empty and writes no-op (claiming a reward explains
  what to run), so a Phase 1 database never breaks the app.
- **Navigation:** Rewards replaced Progress in the five-tab bar; Progress
  remains reachable from Profile (`href: null` tab).

## Phase 3 additions

- **Analytics is read-only and derived:** `services/analytics.ts` fetches
  the last 365 days of `goal_progress` + `xp_events` (date-filtered,
  needed columns only) plus all goals, then computes range stats,
  daily activity, reports and streak runs in pure functions. No new
  tables or SQL — the append-only logs from Phase 1 were designed for
  this, and derived numbers can never disagree with the source rows.
- **Charts are plain Views** (`components/Analytics.tsx`): bar charts and
  a GitHub-style contribution calendar in the black/grey brand scale
  (inverted in dark mode). No chart library keeps the bundle small and
  the design exactly on-brand.
- **Local-day bucketing:** activity is grouped by the user's local date,
  not UTC, so an evening log counts on the day it felt like.
- **Attribute growth per period** is recomputed from goals completed in
  that period using the same `lib/attributes.ts` rules that awarded the
  points, so reports stay consistent without storing snapshots.
- **Home teaser:** one small date-filtered query pair powers the
  "This week" card linking to Progress; navigation is unchanged.


## Phase 4 additions — social & the security model

Phase 4 is where other users appear, so the design rule is: **nobody
reads another user's base tables, ever.** `profiles`, `goals`,
`goal_progress`, `xp_events` and `user_achievements` keep their
own-rows-only RLS from Phases 1–2. Everything social goes through
narrow, opt-in surfaces created by `supabase/phase4.sql`:

- **`public_profiles` view** — safe columns only (no email), rows only
  for public profiles, accepted friends, or yourself; blocked pairs are
  excluded in both directions. Search additionally filters
  `is_public = true`, so private users are unfindable.
- **`leveld_leaderboard(scope, period, category, country)`** —
  SECURITY DEFINER function aggregating `xp_events` internally and
  returning only username/display name/country/totals for **public**
  profiles (friends scope: you + accepted friends who are public, plus
  yourself). Period XP/achievements are computed from the append-only
  logs, so no denormalised stats table can drift.
- **`leveld_twin_suggestions()`** — only public **and** `twin_opt_in`
  profiles, excluding self/friends/pending/blocked. Compatibility %
  (shared-interest Jaccard 60%, level closeness 25%, streak closeness
  15%) is computed in `services/social.ts` from returned interests.
- **`friendships`** — one row per pair (unique index on least/greatest).
  INSERT policy requires the addressee to be public and no block either
  way; only the addressee can accept/decline, and only the
  `status`/`responded_at` columns are updatable (column grants).
- **`feed_events`** — created on goal completion / achievement unlock /
  level-up with a visibility snapshot from the author's
  `achievement_visibility` setting (default `friends`; `private`
  creates no event at all). SELECT policy re-checks at read time:
  public events only while the author is public, friends events only
  for accepted friends, blocked pairs never. Goal titles appear in the
  feed only under the visibility the author chose.
- **`feed_reactions`** — readable/insertable only when the parent event
  is visible to you (the policy subquery is itself RLS-filtered).
- **`messages`** — INSERT policy enforces accepted friendship, no
  block, and the recipient's `message_privacy`; recipients can update
  only `read_at` (column grant). The app polls every 5s; realtime is a
  later upgrade, not a correctness requirement.
- **`blocks` / `reports`** — own-rows only. Blocking also deletes any
  friendship row between the pair (app-side, after the block insert).
- **Helper functions** `leveld_is_friend` / `leveld_is_blocked` are
  SECURITY DEFINER booleans so policies can consult those tables
  without granting direct reads; execute is revoked from public/anon.
- **Graceful degradation:** before `phase4.sql` runs, social screens
  show the setup message and feed writes no-op, so Phases 1–3 are
  unaffected. Defaults are private: `is_public = false`,
  `twin_opt_in = false`, feed visibility `friends`, messages
  `friends`-only.
- **Known limits:** no realtime, no comments, no avatar upload, report
  rows have no admin UI yet, and multi-user behaviour (RLS edge cases)
  needs live testing with two real accounts — the policies were
  designed deny-by-default but not yet exercised end-to-end.

## Phase 5 additions — challenges, boss battles, coach, Year Wrapped

- **Templates in code, state in DB.** Six built-in challenge/boss
  templates live in `src/lib/challenges.ts` (key, duration, daily target,
  XP, boss HP). Joining creates a `user_challenges` row (snapshot of the
  template + the user's own reward); `challenge_checkins` holds one row
  per day (unique per challenge+date). Both tables are own-rows-only RLS,
  like goals — challenges are private by default.
- **Boss = challenge with HP.** Damage per check-in is proportional to
  the capped amount (`damageForCheckin`), so HP reaches zero exactly when
  the target total is met. No separate boss engine to keep in sync.
- **Anti-exploit.** A day's check-in counts at most 2x the daily target;
  completion XP goes through `xp_events` with a unique index per
  challenge (award once, ever), respects the 500/day cap, and is cut to
  25% if a long challenge is "finished" in under a third of its length.
  Completion also touches the streak, re-evaluates achievements, and
  posts a feed event (`challenge_completed` / `boss_defeated`, added to
  the feed check constraint by phase5.sql) at the user's chosen
  visibility — private users post nothing.
- **LEVELD Coach is rule-based, honestly.** `src/services/coach.ts` is
  pure functions over the user's real goals/profile: pace analysis
  (percent done vs percent of time elapsed), nearest-deadline focus,
  streak risk, a 7-day plan spreading remaining work over days left,
  one-tap realistic goal templates, and breaking a big goal into 3
  milestone goals the user accepts. No external AI call, no invented
  advice. A real LLM can be plugged in later behind
  `EXPO_PUBLIC_COACH_API_URL` pointing at the user's own server (secret
  keys must never ship in the app); the coach summary is the payload.
- **Year Wrapped is derived, not stored.** `src/services/wrapped.ts`
  aggregates goals/progress/xp_events/user_achievements for a chosen
  year: XP, levels gained (level from cumulative XP before vs after),
  completions by category, fitness completions, reading pages/books only
  when the goal unit really says so, longest consecutive active-day run,
  most productive month, latest achievement that year, and attribute
  growth recomputed with the same rules that awarded it. Sharing uses
  the React Native Share API with a text summary; the story card is a
  designed in-app view (image export would need a new dependency).
- **Graceful degradation:** before `phase5.sql` runs, challenge screens
  show the setup message; Coach and Wrapped work without it.
