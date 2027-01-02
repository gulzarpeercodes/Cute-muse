// Scripted WebSocket smoke test (Steps 1+2+3+4+5). Server must be running
// on :8787 with short timers, e.g.:
//   LSS_DRAW_SECONDS=4 LSS_VOTE_SECONDS=3 LSS_REVOTE_SECONDS=2 \
//   LSS_REVEAL_SECONDS=3 LSS_COLLECT_GRACE_MS=1000 LSS_KICK_VOTE_SECONDS=4 \
//   LSS_KICK_COOLDOWN_SECONDS=2 LSS_HOST_GRACE_MS=1000 LSS_HEARTBEAT_MS=1000 \
//   LSS_ROOM_TTL_MS=6500 LSS_ROOM_SWEEP_MS=250 npm start
//   npm run smoke
import WebSocket from "ws";
import type { ClientMessage, ServerMessage, Stroke } from "../shared/protocol.js";

const URL = process.env.LSS_URL ?? "ws://localhost:8787";
let failures = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "✅" : "❌"} ${name}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Joined = Extract<ServerMessage, { type: "joined" }>;
type VotingStarted = Extract<ServerMessage, { type: "voting-started" }>;
type RevealStarted = Extract<ServerMessage, { type: "reveal-started" }>;
type ResultsStarted = Extract<ServerMessage, { type: "results-started" }>;

class Client {
  ws!: WebSocket;
  pingCount = 0;
  inbox: ServerMessage[] = [];
  waiters: Array<{ pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }> = [];

  async connect(): Promise<this> {
    this.ws = new WebSocket(URL);
    this.ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw)) as ServerMessage;
      this.inbox.push(msg);
      this.waiters = this.waiters.filter((w) =>
        w.pred(msg) ? (w.resolve(msg), false) : true);
    });
    this.ws.on("ping", () => { this.pingCount++; });
    await new Promise<void>((res, rej) => {
      this.ws.once("open", res); this.ws.once("error", rej);
    });
    return this;
  }
  send(msg: ClientMessage) { this.ws.send(JSON.stringify(msg)); }
  mark() { return this.inbox.length; }
  waitFor(pred: (m: ServerMessage) => boolean, ms = 10000, since = 0): Promise<ServerMessage> {
    const found = this.inbox.slice(since).find(pred);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("timeout waiting for message")), ms);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
    });
  }
  close() { this.ws.close(); }
}

const joined = (m: ServerMessage) => m.type === "joined";
const errored = (m: ServerMessage) => m.type === "error";
const stroke = (color = "#e63946"): Stroke => ({
  tool: "brush", color, size: 0.012,
  points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }, { x: 0.9, y: 0.2 }],
});

async function expectError(c: Client, send: () => void, re: RegExp): Promise<boolean> {
  const since = c.mark();
  send();
  const err = await c.waitFor(errored, 5000, since);
  return err.type === "error" && re.test(err.message);
}

async function vote(c: Client, drawingId: string) {
  const since = c.mark();
  c.send({ type: "vote", drawingId });
  const ack = await c.waitFor((m) => m.type === "vote-accepted", 5000, since);
  if (ack.type !== "vote-accepted" || ack.drawingId !== drawingId)
    throw new Error("vote not accepted");
}

type KickStarted = Extract<ServerMessage, { type: "kick-vote-started" }>;
type KickEnded = Extract<ServerMessage, { type: "kick-vote-ended" }>;
async function startKick(c: Client, targetId: string, reason: "wrote-name" | "cheating" | "offensive") {
  const since = c.mark();
  c.send({ type: "start-kick-vote", playerId: targetId, reason });
  return await c.waitFor((m) => m.type === "kick-vote-started", 5000, since) as KickStarted;
}
async function castKick(c: Client, yes: boolean) {
  c.send({ type: "cast-kick-vote", yes });
  await sleep(120); // let the server process + broadcast
}
const latestState = (c: Client) => {
  for (let i = c.inbox.length - 1; i >= 0; i--) {
    const m = c.inbox[i];
    if (m.type === "room-state" || m.type === "joined") return m.state;
  }
  return null;
};

// Create a room, set min=4, join everyone, host starts. Returns clients by name.
async function makeGame(names: string[]) {
  const clients = new Map<string, Client>();
  const infos = new Map<string, Joined>();
  const host = await new Client().connect();
  host.send({ type: "create-room", nickname: names[0] });
  const hostJoined = await host.waitFor(joined) as Joined;
  clients.set(names[0], host);
  infos.set(names[0], hostJoined);
  host.send({ type: "set-min-players", minPlayers: 4 });
  for (const name of names.slice(1)) {
    const c = await new Client().connect();
    c.send({ type: "join-room", nickname: name, code: hostJoined.code });
    infos.set(name, await c.waitFor(joined) as Joined);
    clients.set(name, c);
  }
  host.send({ type: "start-game" });
  await host.waitFor((m) => m.type === "room-state" && m.state.phase === "drawing");
  return { code: hostJoined.code, clients, infos, host };
}

// Alive players submit; returns own drawingIds by name + voting payload.
async function drawAndVote(
  game: Awaited<ReturnType<typeof makeGame>>, aliveNames: string[], round: number,
  waitClient: Client = game.host,
) {
  const own = new Map<string, string>();
  for (const [i, name] of aliveNames.entries()) {
    const c = game.clients.get(name)!;
    const since = c.mark();
    c.send({ type: "submit-drawing", strokes: [stroke(["#e63946", "#2a9d8f", "#415a77", "#7b5ea7", "#f4845f"][i % 5])] });
    const ack = await c.waitFor((m) => m.type === "drawing-accepted", 5000, since);
    if (ack.type === "drawing-accepted") own.set(name, ack.drawingId);
  }
  const voting = await waitClient.waitFor(
    (m) => m.type === "voting-started" && m.round === round && !m.isRevote,
  ) as VotingStarted;
  return { own, voting };
}

function checkAnonymous(label: string, payload: unknown, playerIds: string[], nicknames: string[]) {
  const raw = JSON.stringify(payload);
  check(`${label}: NO author IDs/names in voting payload`,
    !/author/i.test(raw) &&
    playerIds.every((id) => !raw.includes(id)) &&
    nicknames.every((n) => !raw.includes(n)));
}

async function main() {
  // ============ Scenario A: lobby + drawing + voting + elimination ============
  const host = await new Client().connect();
  host.send({ type: "create-room", nickname: "Hosty" });
  const hostJoined = await host.waitFor(joined) as Joined;
  const code = hostJoined.code;
  check("create room returns 5-char code", code.length === 5);
  check("host is host, minPlayers default 6", hostJoined.state.hostId === hostJoined.playerId && hostJoined.state.minPlayers === 6);
  check("start gated below minimum", hostJoined.state.canStart === false);

  const p2 = await new Client().connect();
  p2.send({ type: "join-room", nickname: "Zoya", code });
  const p2Joined = await p2.waitFor(joined) as Joined;
  check("second player joins", p2Joined.type === "joined");

  const dup = await new Client().connect();
  dup.send({ type: "join-room", nickname: "zoya", code });
  const dupErr = await dup.waitFor(errored);
  check("duplicate nickname rejected (case-insensitive)",
    dupErr.type === "error" && /already taken/.test(dupErr.message));
  dup.close();

  host.send({ type: "start-game" });
  const startErr = await host.waitFor((m) => errored(m) && /at least 6/.test((m as any).message));
  check("start rejected below 6", startErr.type === "error");
  host.send({ type: "set-min-players", minPlayers: 4 });
  const state4 = await host.waitFor((m) => m.type === "room-state" && m.state.minPlayers === 4);
  check("host can set minimum to 4 (testing)", state4.type === "room-state");

  const p3 = await new Client().connect();
  p3.send({ type: "join-room", nickname: "Ali", code });
  await p3.waitFor(joined);
  let p4 = await new Client().connect();
  p4.send({ type: "join-room", nickname: "Mina", code });
  const p4Joined = await p4.waitFor(joined) as Joined;
  const canStart = await host.waitFor((m) => m.type === "room-state" && m.state.canStart);
  check("canStart at 4 players with min=4", canStart.type === "room-state");

  check("non-host kick rejected",
    await expectError(p2, () => p2.send({ type: "kick", playerId: hostJoined.playerId }), /Only the host/));

  // Reconnect with session token restores seat
  p4.close();
  await sleep(300);
  const awayState = await host.waitFor((m) =>
    m.type === "room-state" && m.state.players.some((p) => p.nickname === "Mina" && !p.connected));
  check("disconnect marks player away, seat held", awayState.type === "room-state");
  p4 = await new Client().connect();
  p4.send({ type: "reconnect", code, sessionToken: p4Joined.sessionToken });
  const rejoined = await p4.waitFor(joined) as Joined;
  check("reconnect with token restores same seat/nickname",
    rejoined.state.players.filter((p) => p.nickname === "Mina").length === 1);

  const bad = await new Client().connect();
  bad.send({ type: "reconnect", code, sessionToken: "nope" });
  check("bad session token rejected", (await bad.waitFor(errored)).type === "error");
  bad.close();

  // Host kick: removed, notified, cannot rejoin (nickname or token)
  const aliId = canStart.type === "room-state"
    ? canStart.state.players.find((p) => p.nickname === "Ali")!.id : "";
  const aliToken = ((await p3.waitFor(joined)) as Joined).sessionToken;
  host.send({ type: "kick", playerId: aliId });
  check("kicked player notified", (await p3.waitFor((m) => m.type === "kicked")).type === "kicked");
  const rejoin = await new Client().connect();
  rejoin.send({ type: "join-room", nickname: "Ali", code });
  const rejoinErr = await rejoin.waitFor(errored);
  check("kicked nickname cannot rejoin", rejoinErr.type === "error" && /kicked/.test(rejoinErr.message));
  rejoin.close();
  const rejoin2 = await new Client().connect();
  rejoin2.send({ type: "reconnect", code, sessionToken: aliToken });
  check("kicked token cannot reconnect", (await rejoin2.waitFor(errored)).type === "error");
  rejoin2.close();

  const p5 = await new Client().connect();
  p5.send({ type: "join-room", nickname: "Sara", code });
  const p5Joined = await p5.waitFor(joined) as Joined;
  host.send({ type: "start-game" });
  const started = await host.waitFor((m) => m.type === "room-state" && m.state.phase === "drawing");
  check("host start -> drawing phase", started.type === "room-state");
  if (started.type === "room-state") {
    check("prompt given", !!started.state.prompt);
    check("server deadline set (~test timer)", !!started.state.deadlineEpochMs &&
      started.state.deadlineEpochMs - started.state.serverNowEpochMs > 1000);
    check("drawingTotal = 4", started.state.drawingTotal === 4);
  }

  // Early submits; own drawingId acked privately
  const submit = async (c: Client, strokes: Stroke[]) => {
    const since = c.mark();
    c.send({ type: "submit-drawing", strokes });
    const ack = await c.waitFor((m) => m.type === "drawing-accepted", 5000, since);
    return ack.type === "drawing-accepted" ? ack.drawingId : "";
  };
  const hostDrawing = await submit(host, [stroke()]);
  const oneIn = await p2.waitFor((m) => m.type === "room-state" && m.state.submittedCount === 1);
  check("early submit counted (1/4)", oneIn.type === "room-state");
  check("submission ack gives own drawingId", hostDrawing.length > 0);

  // Reconnect during drawing
  p2.close();
  await sleep(300);
  const p2b = await new Client().connect();
  p2b.send({ type: "reconnect", code, sessionToken: p2Joined.sessionToken });
  const p2Rejoined = await p2b.waitFor(joined) as Joined;
  check("reconnect during drawing: prompt + deadline restored",
    p2Rejoined.state.phase === "drawing" && !!p2Rejoined.state.prompt && !!p2Rejoined.state.deadlineEpochMs);
  const zoyaDrawing = await submit(p2b, [stroke(), stroke()]);

  // Sara disconnects, never submits -> blank. Mina auto-submits on collect.
  p5.close();
  let minaDrawing = "";
  p4.waitFor((m) => m.type === "collect-drawings", 15000).then(async () => {
    minaDrawing = await submit(p4, [stroke()]);
  });

  const votingA = await host.waitFor((m) => m.type === "voting-started", 20000) as VotingStarted;
  check("timer expiry auto-collects -> voting phase", votingA.drawings.length === 4);
  check("blank drawing for disconnected player",
    votingA.drawings.some((d) => d.strokes.length === 0));
  check("submitted drawings keep strokes",
    votingA.drawings.filter((d) => d.strokes.length > 0).length === 3);
  checkAnonymous("A", votingA,
    [hostJoined, p2Joined, p4Joined, p5Joined].map((j) => j.playerId),
    ["Hosty", "Zoya", "Mina", "Sara"]);
  check("drawings carry only drawingId+strokes",
    votingA.drawings.every((d) => Object.keys(d).sort().join(",") === "drawingId,strokes"));
  const saraDrawing = votingA.drawings
    .map((d) => d.drawingId)
    .find((id) => ![hostDrawing, zoyaDrawing, minaDrawing].includes(id))!;

  // Self-vote rejected server-side; vote + change vote; disconnected absent
  check("self-vote rejected server-side",
    await expectError(host, () => host.send({ type: "vote", drawingId: hostDrawing }), /own drawing/));
  await vote(host, saraDrawing);
  await vote(p2b, saraDrawing);
  await vote(p4, zoyaDrawing);
  await vote(p4, saraDrawing); // change of mind before timer ends
  const votedState = await host.waitFor((m) =>
    m.type === "room-state" && m.state.votedCount === 3 && m.state.votingTotal === 4);
  check("voted count 3/4 (disconnected player's vote absent)", votedState.type === "room-state");
  check("no per-drawing tallies in room state",
    !/tally|votesFor/i.test(JSON.stringify(votedState)));

  // Reconnect during voting restores drawings + own vote + own drawingId
  p4.close();
  await sleep(200);
  const p4b = await new Client().connect();
  p4b.send({ type: "reconnect", code, sessionToken: p4Joined.sessionToken });
  const minaBack = await p4b.waitFor(joined) as Joined;
  check("reconnect during voting: phase + drawings restored",
    minaBack.state.phase === "voting" && minaBack.voting?.drawings.length === 4);
  check("reconnect during voting: own vote + own drawingId restored",
    minaBack.yourVoteDrawingId === saraDrawing && minaBack.yourDrawingId === minaDrawing);

  const revealA = await host.waitFor((m) => m.type === "reveal-started", 15000) as RevealStarted;
  check("most-voted player eliminated (Sara, 3 votes incl. changed vote)",
    revealA.eliminatedNickname === "Sara" &&
    revealA.results.find((r) => r.eliminated)?.votes === 3 &&
    revealA.aliveCount === 3 && !revealA.wasRevote && !revealA.randomTiebreak);
  check("reveal: others stay anonymous with counts",
    revealA.results.length === 4 &&
    revealA.results.every((r) => !("nickname" in r) && !("authorId" in r)));

  // Reconnect during reveal
  p2b.close();
  await sleep(200);
  const p2c = await new Client().connect();
  p2c.send({ type: "reconnect", code, sessionToken: p2Joined.sessionToken });
  const zoyaBack = await p2c.waitFor(joined) as Joined;
  check("reconnect during reveal: reveal restored",
    zoyaBack.state.phase === "reveal" && zoyaBack.reveal?.eliminatedNickname === "Sara");

  // Host skips reveal -> 3 alive -> FINAL round (vote for BEST)
  const sinceFinal = host.mark();
  host.send({ type: "next-round" });
  const finalA = await host.waitFor(
    (m) => m.type === "room-state" && m.state.phase === "drawing" && m.state.isFinal,
    5000, sinceFinal);
  check("3 alive -> final drawing round (isFinal, 3 drawers)",
    finalA.type === "room-state" && finalA.state.aliveCount === 3 &&
    finalA.state.drawingTotal === 3 && finalA.state.round === 2 &&
    finalA.state.players.find((p) => p.nickname === "Sara")?.alive === false);
  const gameA = { code, clients: new Map([["Hosty", host], ["Zoya", p2c], ["Mina", p4b]]),
    infos: new Map(), host } as any;
  const finA = await drawAndVote(gameA, ["Hosty", "Zoya", "Mina"], 2);
  check("final voting: isFinal, 3 anonymous drawings",
    finA.voting.isFinal === true && finA.voting.drawings.length === 3);
  checkAnonymous("A final", finA.voting,
    [hostJoined, p2Joined, p4Joined, p5Joined].map((j) => j.playerId),
    ["Hosty", "Zoya", "Mina", "Sara"]);
  check("final self-vote rejected",
    await expectError(host, () => host.send({ type: "vote", drawingId: finA.own.get("Hosty")! }), /own drawing/));
  // Vote for BEST: Zoya gets 2 (Hosty + Mina), Hosty gets 1 (Zoya). Sara away.
  await vote(host, finA.own.get("Zoya")!);
  await vote(p2c, finA.own.get("Hosty")!);
  await vote(p4b, finA.own.get("Zoya")!);
  const resultsA = await host.waitFor((m) => m.type === "results-started", 15000) as ResultsStarted;
  check("final best-vote winner correct (Zoya)",
    resultsA.winnerNickname === "Zoya" && !resultsA.wasRevote && !resultsA.randomTiebreak &&
    resultsA.winningDrawing.drawingId === finA.own.get("Zoya"));
  check("results gallery: all rounds, drawings, authors, badges",
    resultsA.rounds.length === 2 &&
    resultsA.rounds[0].drawings.length === 4 && !resultsA.rounds[0].isFinal &&
    resultsA.rounds[1].drawings.length === 3 && resultsA.rounds[1].isFinal &&
    resultsA.rounds[0].drawings.map((d) => d.authorNickname).sort().join() === "Hosty,Mina,Sara,Zoya" &&
    resultsA.rounds[0].drawings.find((d) => d.authorNickname === "Sara")?.eliminated === true &&
    resultsA.rounds[0].drawings.find((d) => d.authorNickname === "Sara")?.votes === 3 &&
    resultsA.rounds[1].drawings.find((d) => d.authorNickname === "Zoya")?.winner === true &&
    resultsA.rounds[1].drawings.find((d) => d.authorNickname === "Zoya")?.votes === 2 &&
    resultsA.rounds.every((r) => r.prompt.length > 0));
  // Reconnect during results restores winner + gallery
  p4b.close();
  await sleep(200);
  const p4c = await new Client().connect();
  p4c.send({ type: "reconnect", code, sessionToken: p4Joined.sessionToken });
  const minaResults = await p4c.waitFor(joined) as Joined;
  check("reconnect during results: results restored",
    minaResults.state.phase === "results" && minaResults.results?.winnerNickname === "Zoya" &&
    minaResults.results?.rounds.length === 2);
  // Play again: non-host rejected, host resets to lobby, kicked stay barred
  check("non-host play-again rejected",
    await expectError(p2c, () => p2c.send({ type: "play-again" }), /Only the host/));
  const sinceLobby = host.mark();
  host.send({ type: "play-again" });
  const lobbyA = await host.waitFor(
    (m) => m.type === "room-state" && m.state.phase === "lobby", 5000, sinceLobby);
  check("play again -> lobby, everyone alive again, min setting kept, round reset",
    lobbyA.type === "room-state" && lobbyA.state.round === 0 &&
    lobbyA.state.minPlayers === 4 && lobbyA.state.players.length === 4 &&
    lobbyA.state.players.every((pl) => pl.alive) && lobbyA.state.canStart);
  const aliAgain = await new Client().connect();
  aliAgain.send({ type: "join-room", nickname: "Ali", code });
  const aliErr = await aliAgain.waitFor(errored);
  check("kicked player still barred after play again",
    aliErr.type === "error" && /kicked/.test(aliErr.message));
  aliAgain.close();
  const sinceStart2 = host.mark();
  host.send({ type: "start-game" });
  const game2 = await host.waitFor(
    (m) => m.type === "room-state" && m.state.phase === "drawing" && m.state.round === 1 && !m.state.isFinal,
    5000, sinceStart2);
  check("second game starts after play again (round 1, 4 drawers)",
    game2.type === "room-state" && game2.state.drawingTotal === 4);
  for (const c of [host, p2c, p3, p4c]) c.close();

  // ============ Scenario B: tie -> revote -> resolved ============
  {
    const names = ["Bina", "Carl", "Dana", "Emil"];
    const game = await makeGame(names);
    const { own, voting } = await drawAndVote(game, names, 1);
    checkAnonymous("B", voting, [...game.infos.values()].map((j) => j.playerId), names);
    const [bina, carl, dana, emil] = names.map((n) => game.clients.get(n)!);
    // 2-2 tie between Bina and Carl
    await vote(bina, own.get("Carl")!);
    await vote(carl, own.get("Bina")!);
    await vote(dana, own.get("Bina")!);
    await vote(emil, own.get("Carl")!);
    const revote = await game.host.waitFor(
      (m) => m.type === "voting-started" && m.isRevote, 15000) as VotingStarted;
    check("tie -> revote between tied drawings only",
      revote.drawings.length === 2 &&
      revote.drawings.every((d) => [own.get("Bina"), own.get("Carl")].includes(d.drawingId)));
    checkAnonymous("B revote", revote, [...game.infos.values()].map((j) => j.playerId), names);
    check("vote for non-tied drawing rejected in revote",
      await expectError(dana, () => dana.send({ type: "vote", drawingId: own.get("Dana")! }), /isn't in this vote|own drawing/));
    await vote(bina, own.get("Carl")!);
    await vote(carl, own.get("Bina")!);
    await vote(dana, own.get("Bina")!);
    await vote(emil, own.get("Bina")!);
    const reveal = await game.host.waitFor((m) => m.type === "reveal-started", 15000) as RevealStarted;
    check("revote resolves tie (Bina out, 3-1)",
      reveal.eliminatedNickname === "Bina" && reveal.wasRevote && !reveal.randomTiebreak &&
      reveal.results.find((r) => r.eliminated)?.votes === 3);
    const finalDraw = await game.host.waitFor(
      (m) => m.type === "room-state" && m.state.phase === "drawing" && m.state.isFinal, 15000);
    check("reveal auto-advances to final round", finalDraw.type === "room-state");
    // Finalists Carl/Dana/Emil draw; Bina (eliminated) votes for BEST too.
    const fin = await drawAndVote(game, ["Carl", "Dana", "Emil"], 2);
    check("B final voting isFinal + anonymous", fin.voting.isFinal && fin.voting.drawings.length === 3);
    checkAnonymous("B final", fin.voting, [...game.infos.values()].map((j) => j.playerId), names);
    // 2-2 tie for best between Carl and Dana
    await vote(bina, fin.own.get("Carl")!);
    await vote(carl, fin.own.get("Dana")!);
    await vote(dana, fin.own.get("Carl")!);
    await vote(emil, fin.own.get("Dana")!);
    const finRevote = await game.host.waitFor(
      (m) => m.type === "voting-started" && m.isRevote && m.isFinal, 15000) as VotingStarted;
    check("final tie -> revote between tied best drawings",
      finRevote.drawings.length === 2 &&
      finRevote.drawings.every((d) => [fin.own.get("Carl"), fin.own.get("Dana")].includes(d.drawingId)));
    await vote(bina, fin.own.get("Carl")!);
    await vote(carl, fin.own.get("Dana")!);
    await vote(dana, fin.own.get("Carl")!);
    await vote(emil, fin.own.get("Carl")!);
    const results = await game.host.waitFor((m) => m.type === "results-started", 15000) as ResultsStarted;
    check("final revote resolves best-vote tie (Carl wins 3-1)",
      results.winnerNickname === "Carl" && results.wasRevote && !results.randomTiebreak &&
      results.rounds.length === 2 &&
      results.rounds[1].drawings.find((d) => d.authorNickname === "Carl")?.winner === true);
    for (const c of game.clients.values()) c.close();
  }

  // ============ Scenario C: tie -> revote tie -> random pick ============
  {
    const names = ["Faye", "Gus", "Hana", "Ivan"];
    const game = await makeGame(names);
    const { own } = await drawAndVote(game, names, 1);
    const [faye, gus, hana, ivan] = names.map((n) => game.clients.get(n)!);
    const tieVotes = async () => {
      await vote(faye, own.get("Gus")!);
      await vote(gus, own.get("Faye")!);
      await vote(hana, own.get("Faye")!);
      await vote(ivan, own.get("Gus")!);
    };
    await tieVotes();
    await game.host.waitFor((m) => m.type === "voting-started" && m.isRevote, 15000);
    await tieVotes(); // still 2-2
    const reveal = await game.host.waitFor((m) => m.type === "reveal-started", 15000) as RevealStarted;
    check("still tied after revote -> random pick among tied",
      reveal.randomTiebreak && reveal.wasRevote &&
      ["Faye", "Gus"].includes(reveal.eliminatedNickname) &&
      reveal.results.every((r) => r.votes === 2));
    const since = game.host.mark();
    game.host.send({ type: "next-round" });
    const finalState = await game.host.waitFor(
      (m) => m.type === "room-state" && m.state.phase === "drawing" && m.state.isFinal, 5000, since);
    check("random-tiebreak game reaches final round", finalState.type === "room-state");
    if (finalState.type === "room-state") {
      const finalists = finalState.state.players.filter((pl) => pl.alive).map((pl) => pl.nickname);
      const outName = finalState.state.players.find((pl) => !pl.alive)!.nickname;
      const fin = await drawAndVote(game, finalists, 2);
      const [f1, f2, f3] = finalists;
      const bestTie = async () => {
        await vote(game.clients.get(f1)!, fin.own.get(f2)!);
        await vote(game.clients.get(f2)!, fin.own.get(f1)!);
        await vote(game.clients.get(f3)!, fin.own.get(f1)!);
        await vote(game.clients.get(outName)!, fin.own.get(f2)!);
      };
      await bestTie(); // 2-2 for best
      await game.host.waitFor((m) => m.type === "voting-started" && m.isRevote && m.isFinal, 15000);
      await bestTie(); // still 2-2
      const results = await game.host.waitFor((m) => m.type === "results-started", 15000) as ResultsStarted;
      check("final still tied after revote -> random winner among tied, announced",
        results.randomTiebreak && results.wasRevote && [f1, f2].includes(results.winnerNickname));
    }
    for (const c of game.clients.values()) c.close();
  }

  // ============ Scenario D: eliminated player spectates + votes ============
  {
    const names = ["Jia", "Kofi", "Lena", "Milo", "Nina"];
    const game = await makeGame(names);
    const r1 = await drawAndVote(game, names, 1);
    for (const n of names.slice(0, 4)) await vote(game.clients.get(n)!, r1.own.get("Nina")!);
    await vote(game.clients.get("Nina")!, r1.own.get("Jia")!);
    const reveal1 = await game.host.waitFor((m) => m.type === "reveal-started", 15000) as RevealStarted;
    check("D round 1: Nina eliminated, 4 alive",
      reveal1.eliminatedNickname === "Nina" && reveal1.aliveCount === 4);
    const sinceDraw = game.host.mark();
    game.host.send({ type: "next-round" });
    const round2 = await game.host.waitFor(
      (m) => m.type === "room-state" && m.state.phase === "drawing" && m.state.round === 2,
      5000, sinceDraw);
    check("D round 2: drawing again, drawingTotal = 4 alive",
      round2.type === "room-state" && round2.state.drawingTotal === 4 &&
      round2.state.players.find((p) => p.nickname === "Nina")?.alive === false);
    check("eliminated player cannot draw",
      await expectError(game.clients.get("Nina")!,
        () => game.clients.get("Nina")!.send({ type: "submit-drawing", strokes: [stroke()] }),
        /eliminated/));
    const r2 = await drawAndVote(game, names.slice(0, 4), 2);
    check("D round 2: only alive players' drawings in vote", r2.voting.drawings.length === 4);
    // Nina (eliminated) votes too — her vote must count.
    await vote(game.clients.get("Nina")!, r2.own.get("Milo")!);
    await vote(game.clients.get("Jia")!, r2.own.get("Milo")!);
    await vote(game.clients.get("Kofi")!, r2.own.get("Milo")!);
    await vote(game.clients.get("Lena")!, r2.own.get("Milo")!);
    await vote(game.clients.get("Milo")!, r2.own.get("Jia")!);
    const allVoted = await game.host.waitFor((m) =>
      m.type === "room-state" && m.state.votedCount === 5 && m.state.votingTotal === 5);
    check("eliminated player's vote counted (5/5 voted)", allVoted.type === "room-state");
    const reveal2 = await game.host.waitFor(
      (m) => m.type === "reveal-started" && m.round === 2, 15000) as RevealStarted;
    check("D round 2: Milo out with 4 votes (incl. eliminated Nina's)",
      reveal2.eliminatedNickname === "Milo" &&
      reveal2.results.find((r) => r.eliminated)?.votes === 4 &&
      reveal2.aliveCount === 3);
    const since = game.host.mark();
    game.host.send({ type: "next-round" });
    const final = await game.host.waitFor(
      (m) => m.type === "room-state" && m.state.phase === "drawing" && m.state.isFinal, 5000, since);
    check("D reaches final round with 3 alive",
      final.type === "room-state" && final.state.aliveCount === 3 && final.state.drawingTotal === 3);
    check("eliminated players cannot draw in final",
      await expectError(game.clients.get("Nina")!,
        () => game.clients.get("Nina")!.send({ type: "submit-drawing", strokes: [stroke()] }),
        /eliminated/));
    const fin = await drawAndVote(game, ["Jia", "Kofi", "Lena"], 3);
    checkAnonymous("D final", fin.voting, [...game.infos.values()].map((j) => j.playerId), names);
    // All 5 vote for BEST (incl. eliminated Nina + Milo): Jia wins 3-1-1.
    await vote(game.clients.get("Nina")!, fin.own.get("Jia")!);
    await vote(game.clients.get("Milo")!, fin.own.get("Jia")!);
    await vote(game.clients.get("Kofi")!, fin.own.get("Jia")!);
    await vote(game.clients.get("Jia")!, fin.own.get("Kofi")!);
    await vote(game.clients.get("Lena")!, fin.own.get("Kofi")!);
    const results = await game.host.waitFor((m) => m.type === "results-started", 15000) as ResultsStarted;
    check("D final: eliminated votes count, Jia wins best-vote 3-2",
      results.winnerNickname === "Jia" &&
      results.rounds[2].drawings.find((d) => d.authorNickname === "Jia")?.votes === 3);
    check("D gallery: 3 rounds with 5/4/3 drawings",
      results.rounds.length === 3 &&
      results.rounds.map((r) => r.drawings.length).join() === "5,4,3" &&
      results.rounds[0].drawings.find((d) => d.authorNickname === "Nina")?.eliminated === true &&
      results.rounds[1].drawings.find((d) => d.authorNickname === "Milo")?.eliminated === true);
    for (const c of game.clients.values()) c.close();
  }


  // ============ Scenario E: kick vote passes during drawing (5 players) ============
  {
    const names = ["Eda", "Finn", "Gia", "Hugo", "Ines"];
    const game = await makeGame(names);
    const id = (n: string) => game.infos.get(n)!.playerId;
    const ines = game.clients.get("Ines")!;
    // Ines submits early; her drawing must vanish if she is kicked.
    const sinceAck = ines.mark();
    ines.send({ type: "submit-drawing", strokes: [stroke()] });
    const inesAck = await ines.waitFor((m) => m.type === "drawing-accepted", 5000, sinceAck);
    const inesDrawing = inesAck.type === "drawing-accepted" ? inesAck.drawingId : "";
    const finn = game.clients.get("Finn")!;
    const started = await startKick(finn, id("Ines"), "cheating");
    check("kick vote started: reason + target shown, initiator counts as yes",
      started.kickVote.targetNickname === "Ines" && started.kickVote.reason === "cheating" &&
      started.kickVote.initiatorNickname === "Finn" && started.kickVote.yesCount === 1);
    check("kick vote needed = 3 (more than half of 4 others, min 3)",
      started.kickVote.needed === 3 && started.kickVote.eligibleCount === 4);
    check("target cannot vote in own kick vote",
      await expectError(ines, () => ines.send({ type: "cast-kick-vote", yes: false }), /own kick vote/));
    check("second kick vote rejected while one is running",
      await expectError(game.clients.get("Gia")!,
        () => game.clients.get("Gia")!.send({ type: "start-kick-vote", playerId: id("Hugo"), reason: "offensive" }),
        /already running/));
    const sinceEnd = finn.mark();
    await castKick(game.clients.get("Gia")!, true);
    await castKick(game.clients.get("Hugo")!, true); // 3 yes -> passes
    const ended = await finn.waitFor((m) => m.type === "kick-vote-ended", 5000, sinceEnd) as KickEnded;
    check("kick vote passes at 3 yes", ended.passed && ended.targetNickname === "Ines" && ended.reason === "cheating");
    check("kicked player notified with reason",
      ((await ines.waitFor((m) => m.type === "kicked")) as any).reason?.includes("cheating"));
    await sleep(200);
    const afterKick = latestState(game.host);
    check("after kick: 4 players, drawingTotal 4, submitted reset, no kick vote",
      afterKick?.players.length === 4 && afterKick?.drawingTotal === 4 &&
      afterKick?.submittedCount === 0 && afterKick?.kickVote === null &&
      !afterKick?.players.some((pl) => pl.nickname === "Ines"));
    const rejoinName = await new Client().connect();
    rejoinName.send({ type: "join-room", nickname: "Ines", code: game.code });
    check("kick-voted nickname cannot rejoin",
      /kicked/.test(((await rejoinName.waitFor(errored)) as any).message ?? ""));
    rejoinName.close();
    const rejoinToken = await new Client().connect();
    rejoinToken.send({ type: "reconnect", code: game.code, sessionToken: game.infos.get("Ines")!.sessionToken });
    check("kick-voted token cannot reconnect",
      /kicked/.test(((await rejoinToken.waitFor(errored)) as any).message ?? ""));
    rejoinToken.close();
    const { own, voting } = await drawAndVote(game, names.slice(0, 4), 1);
    check("kicked player's drawing excluded from voting",
      voting.drawings.length === 4 && !voting.drawings.some((d) => d.drawingId === inesDrawing));
    checkAnonymous("E", voting, names.map(id), names);
    await vote(game.clients.get("Eda")!, own.get("Hugo")!);
    await vote(finn, own.get("Hugo")!);
    await vote(game.clients.get("Gia")!, own.get("Hugo")!);
    await vote(game.clients.get("Hugo")!, own.get("Eda")!);
    const reveal = await game.host.waitFor((m) => m.type === "reveal-started", 15000) as RevealStarted;
    check("E: Hugo eliminated after kick, 3 alive", reveal.eliminatedNickname === "Hugo" && reveal.aliveCount === 3);
    const since = game.host.mark();
    game.host.send({ type: "next-round" });
    const fin = await game.host.waitFor(
      (m) => m.type === "room-state" && m.state.phase === "drawing" && m.state.isFinal, 5000, since);
    check("E reaches final round", fin.type === "room-state");
    for (const c of game.clients.values()) c.close();
  }

  // ============ Scenario F: kick vote fails, cooldown, host kicked ============
  {
    const names = ["Jae", "Kim", "Lou", "Mel"];
    const game = await makeGame(names);
    const id = (n: string) => game.infos.get(n)!.playerId;
    const kim = game.clients.get("Kim")!;
    const started = await startKick(kim, id("Jae"), "offensive");
    check("4-player kick vote needs 3 yes (all other active players)",
      started.kickVote.needed === 3 && started.kickVote.eligibleCount === 3 &&
      started.kickVote.reason === "offensive");
    const sinceEnd = kim.mark();
    await castKick(game.clients.get("Lou")!, false);
    await castKick(game.clients.get("Mel")!, false); // 1 yes, 0 unvoted -> impossible
    const ended = await kim.waitFor((m) => m.type === "kick-vote-ended", 5000, sinceEnd) as KickEnded;
    check("kick vote fails when yes votes can't reach needed", !ended.passed && ended.targetNickname === "Jae");
    await sleep(150);
    check("failed kick vote: host stays, vote cleared",
      latestState(kim)?.players.length === 4 && latestState(kim)?.kickVote === null &&
      latestState(kim)?.hostId === id("Jae"));
    check("kick vote cooldown after failure",
      await expectError(game.clients.get("Lou")!,
        () => game.clients.get("Lou")!.send({ type: "start-kick-vote", playerId: id("Mel"), reason: "cheating" }),
        /cooldown/));
    await sleep(2200); // cooldown (2s test) expires; still in drawing round
    await startKick(kim, id("Jae"), "cheating");
    await castKick(game.clients.get("Lou")!, true);
    await castKick(game.clients.get("Mel")!, true); // 3 yes -> host kicked
    check("host kicked by vote, notified",
      (await game.host.waitFor((m) => m.type === "kicked")).type === "kicked");
    await sleep(250);
    const after = latestState(kim);
    check("host transfers after host kicked; 3 alive -> final round",
      after?.hostId === id("Kim") && after?.players.length === 3 &&
      after?.aliveCount === 3 && after?.phase === "drawing" && after?.isFinal === true);
    const { own, voting } = await drawAndVote(game, ["Kim", "Lou", "Mel"], 1, kim);
    check("final voting after host kick (vote BEST)", voting.isFinal && voting.drawings.length === 3);
    await vote(kim, own.get("Lou")!);
    await vote(game.clients.get("Lou")!, own.get("Kim")!);
    await vote(game.clients.get("Mel")!, own.get("Kim")!);
    const results = await kim.waitFor((m) => m.type === "results-started", 15000) as ResultsStarted;
    check("game completes after host kick (Kim wins best-vote)",
      results.winnerNickname === "Kim" && results.rounds.length === 1);
    for (const c of game.clients.values()) c.close();
  }

  // ============ Scenario G: kick during voting + reconnect mid-kick-vote ============
  {
    const names = ["Nia", "Omar", "Pia", "Quinn", "Ruth"];
    const game = await makeGame(names);
    const id = (n: string) => game.infos.get(n)!.playerId;
    const { own, voting } = await drawAndVote(game, names, 1);
    checkAnonymous("G", voting, names.map(id), names);
    await vote(game.clients.get("Ruth")!, own.get("Pia")!); // Ruth's vote must be removed
    const started = await startKick(game.host, id("Ruth"), "wrote-name");
    check("kick vote during voting: reason shown, names only",
      started.kickVote.reason === "wrote-name" && started.kickVote.targetNickname === "Ruth");
    // Omar disconnects and reconnects mid-kick-vote: banner state restored.
    game.clients.get("Omar")!.close();
    await sleep(250);
    const omar = await new Client().connect();
    omar.send({ type: "reconnect", code: game.code, sessionToken: game.infos.get("Omar")!.sessionToken });
    const omarBack = await omar.waitFor(joined) as Joined;
    game.clients.set("Omar", omar);
    check("reconnect mid-kick-vote: vote state + eligibility restored",
      omarBack.state.kickVote?.targetNickname === "Ruth" && omarBack.canKickVote === true &&
      omarBack.yourKickVote === null && omarBack.voting?.drawings.length === 5);
    const sinceGrid = game.host.mark();
    await castKick(omar, true);
    await castKick(game.clients.get("Pia")!, true); // Nia+Omar+Pia = 3 -> passes
    const grid = await game.host.waitFor(
      (m) => m.type === "voting-started" && m.drawings.length === 4, 5000, sinceGrid) as VotingStarted;
    check("kick during voting removes their drawing from the grid",
      !grid.drawings.some((d) => d.drawingId === own.get("Ruth")));
    checkAnonymous("G after kick", grid, names.map(id), names);
    await sleep(150);
    check("kicked player's cast vote removed (0 voted, 4 players)",
      latestState(game.host)?.votedCount === 0 && latestState(game.host)?.players.length === 4);
    await vote(game.host, own.get("Quinn")!);
    await vote(omar, own.get("Quinn")!);
    await vote(game.clients.get("Pia")!, own.get("Quinn")!);
    await vote(game.clients.get("Quinn")!, own.get("Nia")!);
    const reveal = await game.host.waitFor((m) => m.type === "reveal-started", 15000) as RevealStarted;
    check("G: Quinn eliminated with 3 votes after kick", reveal.eliminatedNickname === "Quinn" && reveal.aliveCount === 3);
    for (const c of game.clients.values()) c.close();
  }

  // ============ Scenario H: disconnect polish ============
  {
    // H1: ALL alive disconnect during drawing — round still resolves.
    const names = ["Tara", "Umar", "Veda", "Walt"];
    const game = await makeGame(names);
    for (const c of game.clients.values()) c.close();
    await sleep(5600); // draw 4s + collect grace 1s -> voting with blank drawings
    const tara = await new Client().connect();
    tara.send({ type: "reconnect", code: game.code, sessionToken: game.infos.get("Tara")!.sessionToken });
    const taraBack = await tara.waitFor(joined) as Joined;
    check("all disconnect during drawing: round resolves to voting (blanks)",
      taraBack.state.phase === "voting" && taraBack.voting?.drawings.length === 4 &&
      taraBack.voting.drawings.every((d) => d.strokes.length === 0));
    tara.close();

    // H2: heartbeat pings, host grace transfer, abandoned room cleanup.
    const sana = await new Client().connect();
    sana.send({ type: "create-room", nickname: "Sana" });
    const sanaJoined = await sana.waitFor(joined) as Joined;
    const others: Client[] = [];
    for (const n of ["Tariq", "Uma", "Vera"]) {
      const c = await new Client().connect();
      c.send({ type: "join-room", nickname: n, code: sanaJoined.code });
      await c.waitFor(joined);
      others.push(c);
    }
    sana.send({ type: "set-min-players", minPlayers: 4 });
    await sleep(1300);
    check("server heartbeat pings clients", sana.pingCount > 0);
    const tariq = others[0];
    const sinceAway = tariq.mark();
    sana.close(); // host disconnects
    const away = await tariq.waitFor((m) => m.type === "room-state" &&
      m.state.players.some((pl) => pl.nickname === "Sana" && !pl.connected), 5000, sinceAway);
    check("host disconnect: away indicator, seat held", away.type === "room-state");
    const transferred = await tariq.waitFor((m) => m.type === "room-state" &&
      m.state.players.find((pl) => pl.nickname === "Tariq")?.isHost === true, 6000, sinceAway);
    check("host transfers after grace period", transferred.type === "room-state");
    const sanaBack = await new Client().connect();
    sanaBack.send({ type: "reconnect", code: sanaJoined.code, sessionToken: sanaJoined.sessionToken });
    const sanaRejoined = await sanaBack.waitFor(joined) as Joined;
    check("old host reconnects as regular player",
      sanaRejoined.state.players.length === 4 &&
      sanaRejoined.state.players.find((pl) => pl.nickname === "Sana")?.isHost === false &&
      sanaRejoined.state.players.find((pl) => pl.nickname === "Tariq")?.isHost === true);
    sanaBack.close();
    for (const c of others) c.close();
    await sleep(7200); // room TTL 6.5s + sweep -> abandoned room deleted
    const late = await new Client().connect();
    late.send({ type: "join-room", nickname: "Late", code: sanaJoined.code });
    const lateErr = await late.waitFor(errored);
    check("abandoned room cleaned up after TTL",
      lateErr.type === "error" && /Room not found/.test(lateErr.message));
    late.close();
  }

  console.log(failures === 0 ? "\nALL SMOKE TESTS PASSED" : `\n${failures} FAILURES`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error("SMOKE ERROR", e); process.exit(1); });
