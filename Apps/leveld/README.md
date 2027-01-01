# LEVELD

**Your Life. Your Level.**

LEVELD turns real-life goals into a game. Set a goal for a day, a week, a
month or a year, write the reward you will give yourself, track your
progress, earn XP, and level up as a person. It is not an ordinary habit
tracker — the long-term vision adds attributes, achievements, boss battles,
friends, leaderboards and an AI coach (see the roadmap below).

This folder contains **all five phases**: foundation, progression, analytics, social, and challenges/coach/Year Wrapped. One codebase for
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

## What Phase 2 includes

- **Level titles:** Novice → Explorer → Apprentice → Adept → Specialist →
  Expert → Master → Grandmaster → Legend, with a level-up celebration when
  completing a goal crosses into a new level
- **Attributes:** Strength, Intelligence, Discipline, Knowledge,
  Consistency and Creativity. Completing a goal trains the attribute its
  category maps to (Fitness → Strength, Reading → Knowledge, …), finishing
  on time also trains Consistency, and finishing anything trains a little
  Discipline. Shown with progress bars on your Profile
- **Achievements:** 12 badges (First Goal, Seven-Day Streak, 30-Day
  Discipline, Reading Master, Fitness Warrior, 100 Tasks, Level 10, …),
  checked automatically after completing goals, logging progress and
  claiming rewards; locked ones show how close you are
- **Rewards tab:** Unlocked (finished, ready to claim), Upcoming (past
  halfway), Locked (still working) and Claimed sections, built from the
  personal reward on each goal. Claiming is saved in the database
- **Streaks:** current + longest streak on Home and Profile, and a
  "streak at risk" warning on Home if you have not logged progress today
- The tab bar stays at five (Home, Goals, Create, Rewards, Profile);
  Progress now opens from Profile, since Rewards is used more often

Phase 2 needs one extra database step: run `supabase/phase2.sql` in the
Supabase SQL Editor **after** `supabase/schema.sql` (see setup below).
Until it is run, Phase 1 features keep working and Phase 2 data simply
does not save yet.

## What Phase 3 includes

- **Analytics dashboard** (Progress, opened from Profile or the "This
  week" card on Home): Week / Month / Year tabs showing XP earned, goals
  completed, active days, progress logged and completion rate — all
  computed from your real goals, progress logs and XP history
- **Charts:** daily activity bars (7 or 30 days), XP per day, and monthly
  bars for the year view, drawn with plain views (no chart library)
- **Contribution calendar:** a GitHub-style heatmap of your last 16 weeks;
  darker squares are busier days, with a Less/More legend and your total
  active days
- **Streak history:** current and longest streak, active days in the last
  year, and a dot for each of your last 14 days
- **Attribute summary:** your strongest attribute, every attribute's
  points, and how much each grew in the selected period
- **Weekly and monthly reports:** this week / last week / this month /
  last month cards (goals completed, XP, most active day, best category,
  streak, completion rate), with honest "no activity yet" states
- No new database step: Phase 3 reads the tables you already have

## What Phase 4 includes

- **Social tab** (Feed / Friends / Leaderboards / Progress Twin); the tab
  bar is now six: Home, Goals, Create, Rewards, Social, Profile
- **Public or private profile** (Profile → Privacy & Social): display
  name, bio, country. A public profile shows only username, level/title,
  XP, streak, achievements and attributes — never your email or goals.
  Private profiles are visible only to accepted friends, and private
  users can send friend requests but not receive them
- **Friends:** search public profiles by username, send/accept/decline
  requests, remove friends, block users (they can no longer request,
  message or see you) and report users
- **Activity feed:** goal completions, achievement unlocks and level-ups
  from you and your friends, at the visibility each person chose
  (public / friends / private — set in Profile), with ♥ reactions
- **Messages:** simple 1-to-1 chat between accepted friends only,
  respecting blocks and your "who can message me" setting
- **Leaderboards:** Global / Country / Friends, Weekly / Monthly
  (season) / All-time, ranked by XP, achievements or consistency.
  Only public profiles appear — going private removes you from every board
- **Progress Twin:** opt-in matching (needs a public profile) based on
  shared improvement areas, similar level and streak, shown as a
  compatibility %. Connect sends a friend request; turn it off any time
  to leave matching

Phase 4 needs one extra database step: run `supabase/phase4.sql` in the
Supabase SQL Editor **after** `supabase/schema.sql` and
`supabase/phase2.sql`. Until it is run, earlier phases keep working and
the Social tab explains what to run.

## What Phase 5 includes

- **Challenges** (Home → Challenges & Boss Battles): join structured
  challenges — 7-Day Reading, 30-Day Fitness, 21-Day Discipline, 14-Day
  Study Sprint — each with a daily target, XP reward and your own written
  reward. Check in daily (extra effort counts up to double the daily
  target), watch progress, complete to earn XP and claim your reward
- **Boss Battles:** The Iron Month and The Quiet War — 30-day bosses with
  HP. Every check-in deals damage; defeat the boss for bonus XP and your
  reward. Sophisticated, not childish: the opponent is the version of
  you that quits
- **LEVELD Coach** (Home → LEVELD Coach): honest guidance computed from
  your real goals — what to focus on, whether you are on pace, streak
  warnings, a plan for your week, one-tap realistic goal templates, and
  breaking a big goal into 3 milestones. It works fully offline with no
  AI API key and makes no external AI calls; every line references your
  actual goals and rewards. (A real LLM can be plugged in later through
  your own server — see `.env.example`. Never put a secret key in the app.)
- **Year Wrapped** (Profile → Year Wrapped): your year in LEVELD — XP,
  levels gained, goals completed by category, active days, longest
  streak, most productive month, biggest achievement, attribute growth —
  as a shareable story card (Share button sends a text summary). Pick
  past years too, once you have data in them

Phase 5 needs one extra database step: run `supabase/phase5.sql` in the
Supabase SQL Editor **after** `phase4.sql`. Until it is run, earlier
phases keep working, Coach and Year Wrapped already work, and the
Challenges screens explain what to run.

## What is NOT done yet

- Device testing on a real phone (Expo Go) — the next step
- Profile picture upload, push notifications, realtime messages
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
4. Then do the same, in order, with `supabase/phase2.sql` (attributes,
   achievements, rewards), `supabase/phase4.sql` (social) and
   `supabase/phase5.sql` (challenges & boss battles). Always run
   `schema.sql` first; each later file builds on the ones before it.
   (Phase 3 analytics and the Coach/Year Wrapped need no SQL.)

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
│   ├── auth/           login, register, forgot-password
│   ├── onboarding.tsx    Username, interests, first goal
│   ├── (tabs)/           Home, Goals, Create, Rewards, Profile (+ Progress via Profile)
│   └── goal/[id].tsx     One goal: log progress, complete, edit, delete
├── src/
│   ├── lib/              supabase.ts, xp.ts, attributes.ts, achievements.ts
│   ├── services/         auth.ts, goals.ts, progression.ts — database calls
│   ├── providers/        AuthProvider: who is logged in, everywhere
│   ├── components/       Reusable UI: buttons, cards, progress bars
│   ├── theme/            White/black colours for light and dark mode
│   ├── constants.ts      Categories, durations, motivation lines
│   └── types.ts          Shapes of Profile, Goal, etc.
├── supabase/schema.sql   Phase 1 tables + privacy rules (run first)
├── supabase/phase2.sql   Phase 2 additions (run second)
├── supabase/phase4.sql   Phase 4 social additions (run third)
├── supabase/phase5.sql   Phase 5 challenges/bosses (run fourth)
└── docs/ARCHITECTURE.md  Why things were built this way
```

Simple rule of thumb: **screens** (`app/`) show things, **services**
(`src/services/`) talk to the database, **lib** (`src/lib/`) holds pure
rules like XP maths. Keeping them separate is what lets LEVELD grow to
Phases 2–5 without a rewrite.

## Roadmap

| Phase | What it adds |
|---|---|
| 1 | Architecture, auth, onboarding, navigation, dashboard, goals, basic XP, database |
| 2 | Level titles, attributes, achievements, reward sections, streaks |
| 3 | Analytics, progress calendar, weekly/monthly reports |
| 4 | Social profiles, friends, feed, messages, leaderboards, Progress Twin |
| 5 (this) | Challenges, Boss Battles, LEVELD Coach, Year Wrapped |

**All five planned phases are built.** What comes next is not more
features: testing on a real phone, fixing what real use reveals, then
store release (developer accounts, app icons/screenshots, privacy policy).

Each phase is built and tested before the next begins, so working features
never break.

## Build an installable Android APK (EAS Build)

This makes a real LEVELD app you install on your phone — no Expo Go.

1. Create a free Expo account at https://expo.dev/signup (use your own email).
2. On your PC, in this folder, run:
   ```
   npm install -g eas-cli
   eas login
   eas build -p android --profile preview
   ```
   The first build asks to create the project on your Expo account and to
   generate an Android keystore — say yes to both (Expo stores it safely).
3. Wait for the build (usually 10–20 minutes on the free tier). When it
   finishes, Expo shows a link / QR code. Open it on your Android phone,
   download the `.apk`, and install it. Android may ask you to allow
   installing from your browser — allow it for this install.
4. Open LEVELD from your home screen and log in as usual.

Notes:

- The `preview` profile in `eas.json` builds an installable APK.
  The `production` profile builds an `.aab` (app bundle) for the Play Store later.
- App settings starting with `EXPO_PUBLIC_` (your Supabase URL and
  publishable key) are read from your local `.env` file during the build.
  Never commit `.env`. If you later build from Expo's servers without this
  computer, add the same values in Expo dashboard → your project →
  Environment variables.

## Simpler design (2027-01-01)

Home now answers one question — "What do I do today?" — with a greeting,
today's progress, a tick-off checklist, your level, one motivation line,
and upcoming goals. The tab bar has four sections (Home, Goals, Create,
Profile); Rewards, Social, statistics, Challenges, Coach and Year Wrapped
live under Profile (Challenges/Coach also under Goals), so nothing was
removed. New users get a 6-step beginner tutorial (skippable, replayable
from Profile → Settings). Goal creation shows only the essentials, with
target/unit/description under "Advanced options".
