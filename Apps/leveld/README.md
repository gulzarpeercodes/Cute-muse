# LEVELD

**Your Life. Your Level.**

LEVELD turns real-life goals into a game. Set a goal for a day, a week, a
month or a year, write the reward you will give yourself, track your
progress, earn XP, and level up as a person. It is not an ordinary habit
tracker — the long-term vision adds attributes, achievements, boss battles,
friends, leaderboards and an AI coach (see the roadmap below).

This folder contains **Phase 1 only**: the foundation. One codebase for
Android and iOS, built with React Native + Expo + TypeScript, with Supabase
(PostgreSQL) as the backend for accounts and cloud data.

> **Honest status:** the app code is complete for Phase 1, but it cannot log
> you in until *you* connect your own free Supabase project (5 minutes,
> steps below). Until then the app opens and clearly says "Backend not
> configured yet" instead of pretending. There is no fake/demo data.

## What Phase 1 includes

- Email registration, login and password recovery (Supabase Auth)
- Onboarding: choose a username, pick the areas you want to improve
  (Fitness, Education, Reading, …), set your first goal and its reward
- Home dashboard: greeting, your level, total XP, XP to next level,
  daily progress %, today's goals, upcoming goals, streak, and a daily
  motivation line
- Goals: daily / weekly / monthly / yearly / custom, with title,
  description, category, deadline, difficulty, target + unit
  (e.g. 20 pages), XP reward and your personal reward
- Goal tracking: log progress (+1/+5/+10 or custom), complete, pause,
  resume, edit, delete; overdue goals are highlighted
- Basic XP system: harder and longer goals earn more XP; a level curve;
  anti-cheating rules (a long goal "finished" minutes after creating it
  earns almost nothing, XP per day is capped, and a goal can award XP
  only once — enforced in the database)
- Progress screen with real stats: level, XP, completion rate, streaks,
  last-7-days activity, XP history
- Profile screen: username and interests, log out
- Minimal white + black design, light and dark mode following your phone
- Your data is private: database rules (Row Level Security) mean each user
  can only ever see their own goals

## What is NOT done yet

- **Phase 2:** attributes (Strength, Intelligence, Discipline, …),
  achievements/badges, locked/unlocked/claimed reward sections, richer streaks
- **Phase 3:** analytics charts, contribution calendar, weekly/monthly reports
- **Phase 4:** social profiles, friends, leaderboards, Progress Twin matching
- **Phase 5:** challenges, Boss Battles, AI assistant, Year Wrapped
- Profile picture upload, sub-tasks/milestones, push notifications
- Publishing to the App Store / Play Store (needs your developer accounts;
  Apple charges yearly, Google a one-time fee — later, when the app is ready)

## Your manual setup (one time, ~10 minutes)

You need a computer with Node.js installed (https://nodejs.org, LTS version)
and the free **Expo Go** app on your phone (App Store / Play Store).

### 1. Create your free Supabase project (the backend)

1. Go to https://supabase.com and sign up (free).
2. Click **New project**, name it `leveld`, choose a database password
   (save it somewhere safe), pick the region closest to you, create it.
3. Wait a minute for it to finish setting up.

### 2. Create the database tables

1. In your Supabase project, open **SQL Editor** (left sidebar).
2. Open the file `supabase/schema.sql` from this folder, copy everything,
   paste it into the SQL Editor, and click **Run**.
3. You should see "Success". This creates the tables and the privacy rules.

### 3. Connect the app to your Supabase

1. In Supabase, go to **Project Settings → API**. You need two values:
   the **Project URL** and the **anon public** key.
2. In this folder, copy `.env.example` to a new file named `.env`.
3. Paste your two values into `.env`. (The anon key is safe to put in an
   app — the privacy rules in the database are what protect your data.
   Never share the `service_role` key; LEVELD does not use it.)

### 4. Run the app

In a terminal, inside this `leveld` folder:

```bash
npm install
npx expo start
```

A QR code appears. Scan it with your phone camera (iPhone) or the Expo Go
app (Android). LEVELD opens on your phone. Register with your email,
finish onboarding, and set your first goal.

Notes:

- If Supabase asks you to confirm your email, check your inbox, confirm,
  then log in. (You can turn email confirmation off in Supabase under
  Authentication → Providers → Email while testing.)
- After changing `.env`, stop the server (Ctrl+C) and run `npx expo start`
  again — settings are read at startup.
- `npm run typecheck` checks the TypeScript for mistakes.

## How the project is organised

```
leveld/
├── app/                  Screens (Expo Router: each file = one screen)
│   ├── index.tsx         Front door: sends you to login / onboarding / app
│   ├── (auth)/           login, register, forgot-password
│   ├── onboarding.tsx    Username, interests, first goal
│   ├── (tabs)/           Home, Goals, Create, Progress, Profile
│   └── goal/[id].tsx     One goal: log progress, complete, edit, delete
├── src/
│   ├── lib/              supabase.ts (backend connection), xp.ts (XP rules)
│   ├── services/         auth.ts and goals.ts — all database calls live here
│   ├── providers/        AuthProvider: who is logged in, everywhere
│   ├── components/       Reusable UI: buttons, cards, progress bars
│   ├── theme/            White/black colours for light and dark mode
│   ├── constants.ts      Categories, durations, motivation lines
│   └── types.ts          Shapes of Profile, Goal, etc.
├── supabase/schema.sql   Database tables + privacy rules (run once)
└── docs/ARCHITECTURE.md  Why things were built this way
```

Simple rule of thumb: **screens** (`app/`) show things, **services**
(`src/services/`) talk to the database, **lib** (`src/lib/`) holds pure
rules like XP maths. Keeping them separate is what lets LEVELD grow to
Phases 2–5 without a rewrite.

## Roadmap

| Phase | What it adds |
|---|---|
| 1 (this) | Architecture, auth, onboarding, navigation, dashboard, goals, basic XP, database |
| 2 | Levels polish, attributes, achievements, reward sections, streaks |
| 3 | Analytics, progress calendar, weekly/monthly reports |
| 4 | Social profiles, friends, leaderboards, Progress Twin |
| 5 | Challenges, Boss Battles, AI assistant, Year Wrapped |

Each phase is built and tested before the next begins, so working features
never break.
