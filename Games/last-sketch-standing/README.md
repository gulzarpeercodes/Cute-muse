# Last Sketch Standing 🎨

Multiplayer drawing elimination game (TypeScript, phone + PC browsers).
Rooms of players draw the same prompt; anonymous drawings are voted on,
the weakest sketch is eliminated, last sketch standing wins.

**▶ Play now: https://last-sketch-standing.onrender.com** — create a
room and share the code with friends (4–8 players, phones or computers).
Note: the free server sleeps after ~15 minutes idle, so the first load
can take about 50 seconds to wake.

**Status: version 1 live — full game loop, kick voting and disconnect
polish.**

## Run it (development)

```bash
cd ~/workspace/games/last-sketch-standing
npm install
npm run dev
```

Then open **http://localhost:5173** — create a room, and join it from
other tabs/phones on the same Wi-Fi using your PC's IP, e.g.
`http://192.168.1.10:5173` (the game server runs on port 8787).

## Run it (single port, built client)

```bash
npm run build
npm start          # serves game + client on http://localhost:8787
```

## Put it online (Render, free)

The game needs one small server running (it holds the rooms and timers),
so it can't go on GitHub Pages alone. Render's free tier works:

1. Push this folder to GitHub (in Cute-muse it would live under
   `Games/last-sketch-standing`).
2. Go to render.com, sign up / log in with GitHub.
3. Click **New → Web Service**, pick the repository.
4. If the game is inside a bigger repo, set **Root Directory** to
   `Games/last-sketch-standing`. (If this folder is the whole repo,
   leave it blank.)
5. Settings: Runtime **Node**, Build Command
   `npm install && npm run build`, Start Command `npm start`,
   Instance Type **Free**. (`render.yaml` in this folder has all of
   this pre-filled if Render offers to use it.)
6. Click **Create Web Service** and wait a few minutes. Render gives
   you a link like `https://last-sketch-standing.onrender.com` —
   that's the game. Share it; friends open it, you create a room,
   they join with the code. No app install needed.
7. Check it's alive any time at `<your-link>/health`.

Good to know:

- **Free tier sleeps:** after ~15 minutes with nobody playing, the
  server goes to sleep. The first person to open the link wakes it —
  that first load can take about **50 seconds**. After that it's
  fast. Tip: open the link yourself a minute before inviting friends.
- Render sets the `PORT` automatically; the server reads it. Nothing
  to configure, no secrets/keys needed.
- Rooms live in server memory, so if the server sleeps/restarts,
  old rooms are gone — just create a new room.
- A `Dockerfile` is included too, if you ever move to another host.

## Test

```bash
# in one terminal (short timers for tests):
LSS_DRAW_SECONDS=4 LSS_VOTE_SECONDS=3 LSS_REVOTE_SECONDS=2 \
LSS_REVEAL_SECONDS=3 LSS_COLLECT_GRACE_MS=1000 LSS_KICK_VOTE_SECONDS=4 \
LSS_KICK_COOLDOWN_SECONDS=2 LSS_HOST_GRACE_MS=1000 LSS_HEARTBEAT_MS=1000 \
LSS_ROOM_TTL_MS=6500 LSS_ROOM_SWEEP_MS=250 npm start
npm run smoke                  # in another: scripted WebSocket checks
npm run typecheck
```

## Structure

- `shared/protocol.ts` — types + messages + stroke model shared by client and server,
- `shared/prompts.ts` — built-in drawing prompts,
  including the architecture rules (anonymous drawings never carry author
  IDs; reconnect by private session token; server authoritative).
- `server/index.ts` — Node + WebSocket (`ws`) game server; also serves the
  built client in production.
- `client/` — Vite + TypeScript web client (vanilla, no framework).
- `scripts/smoke.ts` — automated full-game smoke tests (104 checks).

## Step 1 features

- Nickname + create private room (5-letter code) / join with code
- Live lobby player list, host crown, away status on disconnect
- Host setting: minimum players 4 (testing) or 6 (normal), max 8
- Start button enabled only at/above the chosen minimum

- Host can kick directly in the private room; kicked players are
  notified and cannot rejoin (nickname + session token both barred)
- Duplicate nicknames rejected; reconnect restores your seat via a
  private session token stored in the browser (not your nickname)

## Step 2 features

- Host starts -> server picks a prompt, phase = drawing, **90-second
  server-controlled timer** (clients only display the countdown)
- Canvas: brush, eraser, 10 colours, 4 brush sizes, undo, clear;
  mouse + touch, square responsive canvas, phone + PC
- No image uploads/pasting/drag-drop (paste/drop blocked)
- Drawings are stroke lists (normalised 0–1 coordinates); the server
  stores them under a random drawingId and keeps the author mapping
  **server-side only** — clients never receive author IDs
- "Done" submits early, then you wait; everyone sees submitted count
- At zero the server collects current strokes automatically;
  disconnected players get a blank drawing; game never freezes
- Reconnect during drawing restores seat, prompt and remaining time;
  in-progress strokes are kept in the browser per room+round
- After collection: anonymous voting (Step 3)

## Step 3 features

- Voting: shuffled anonymous drawings (random drawingId + strokes only —
  author IDs/names never sent), **30-second server timer**, tap the weakest,
  change your vote any time before the timer ends; your own drawing is
  marked "⭐ Yours" (via a private submission ack) and self-votes are
  rejected server-side
- Only the voted count (x/y) is shown live — no per-drawing tallies
- Eliminated players stay as spectator-voters: they don't draw, but their
  vote counts every round, including the final
- Tie: 20-second revote between the tied drawings only; still tied, the
  server picks randomly (announced on the reveal)
- Reveal: eliminated player's nickname + drawing shown large, vote counts
  for every drawing (others stay anonymous); auto-advances after 8 seconds,
  host can skip ahead
- Rounds loop with a fresh prompt until 3 players remain, then the
  final round (Step 4)
- Reconnect during voting/reveal restores phase, drawings, your own
  drawing mark and your cast vote; disconnected players simply don't vote

## Step 4 features

- Final round at 3 alive: fresh prompt, the 3 finalists draw (same 90s
  server timer + canvas), eliminated players spectate
- Final voting is clearly labelled **"Vote for the BEST"** (gold
  highlight); everyone votes, including eliminated players; finalists
  can't vote for themselves; drawings stay anonymous + shuffled
- Final tie -> revote between the tied drawings -> still tied, random
  winner among the tied (announced on the results screen)
- Results screen: winner + winning drawing large, then a scrollable
  gallery of **every drawing from every round**, grouped by round with
  prompt, author nickname (revealed only now), vote counts and
  💀 eliminated / 🏆 winner badges
- Play again (host): same room and players back to the lobby, everyone
  alive again, history cleared, minimum-players setting kept, kicked
  players still barred; non-hosts see "waiting for the host"; Leave
  option for everyone
- Reconnect during the final or results restores the exact state

## Step 5 features

Kick voting (host direct-kick in the lobby still works as before):

- During the game (drawing/voting/reveal/results) any player can start a
  kick vote from the "🚫 Vote to kick a player" button: pick a player by
  nickname (kick UI never reveals drawing authors) and a reason —
  **wrote name / cheating / offensive**
- Banner for everyone: "Kick X? Reason: cheating — Yes/No", 20-second
  timer, live yes/no counts, initiator counts as yes, target can't vote
- **Design choice:** eligible voters are the *other active players* —
  connected players except the target, alive + eliminated both count —
  snapshotted when the vote starts (reconnecting voters keep eligibility).
  Passing needs **more than half of eligible, minimum 3 yes**
  (4 players → 3, 5–6 → 3, 7 → 4, 8 → 4). One vote at a time per room;
  a failed vote puts kick votes on a 30-second room-wide cooldown.
  Votes resolve early when the result is decided either way
- Kicked players are notified with the reason and can't rejoin
  (nickname + session token barred, same as host kick)
- Kicked mid-round: their drawing is removed from voting (grid refreshes
  for everyone, still anonymous), votes they cast are removed, and the
  game never freezes. Dropping to 3 alive turns the current drawing
  round into the final (vote for the BEST), or restarts as a fresh final
  if a weakest-vote was open; 2 alive plays a 2-player final; 1 alive
  wins immediately (results screen explains). If the host is kicked,
  host transfers to a connected player

Disconnect polish:

- Away indicators on every screen (lobby, drawing, voting, reveal,
  results) plus toast notifications: went away / reconnected / left /
  kicked / host transferred
- Client shows a "Connection lost — reconnecting" overlay and retries
  with backoff using the private session token; your seat, strokes, vote
  and kick-vote eligibility are restored
- Server heartbeat (ping/pong every 15s) terminates dead sockets so
  players are marked away instead of hanging
- Host disconnect: after a 30-second grace period host transfers to a
  connected player (reconnecting in time keeps the crown)
- Room cleanup: empty rooms are deleted; rooms where everyone has been
  away for 30 minutes are swept. Timers always proceed — blank drawings,
  absent votes, and rounds resolve even if everyone disconnects
