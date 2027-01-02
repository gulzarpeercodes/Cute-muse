import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import {
  DRAW_SECONDS,
  KICK_COOLDOWN_SECONDS,
  KICK_REASONS,
  KICK_VOTE_SECONDS,
  MAX_PLAYERS,
  MIN_PLAYERS_OPTIONS,
  REVEAL_SECONDS,
  REVOTE_SECONDS,
  VOTE_SECONDS,
  type AnonymousDrawing,
  type ClientMessage,
  type KickReason,
  type KickVoteState,
  type MinPlayers,
  type Phase,
  type ResultsPayload,
  type RevealPayload,
  type RoomState,
  type ServerMessage,
  type Stroke,
  type VotingPayload,
} from "../shared/protocol.js";
import { PROMPTS } from "../shared/prompts.js";

const PORT = Number(process.env.PORT ?? 8787);
// Test overrides only; production uses the protocol constants.
const DRAW_MS = Number(process.env.LSS_DRAW_SECONDS ?? DRAW_SECONDS) * 1000;
const VOTE_MS = Number(process.env.LSS_VOTE_SECONDS ?? VOTE_SECONDS) * 1000;
const REVOTE_MS = Number(process.env.LSS_REVOTE_SECONDS ?? REVOTE_SECONDS) * 1000;
const REVEAL_MS = Number(process.env.LSS_REVEAL_SECONDS ?? REVEAL_SECONDS) * 1000;
const COLLECT_GRACE_MS = Number(process.env.LSS_COLLECT_GRACE_MS ?? 2000);
const KICK_VOTE_MS = Number(process.env.LSS_KICK_VOTE_SECONDS ?? KICK_VOTE_SECONDS) * 1000;
const KICK_COOLDOWN_MS = Number(process.env.LSS_KICK_COOLDOWN_SECONDS ?? KICK_COOLDOWN_SECONDS) * 1000;
// Disconnect polish (Step 5): heartbeat detects dead sockets, host transfers
// after a grace period, abandoned rooms are cleaned up after a TTL.
const HEARTBEAT_MS = Number(process.env.LSS_HEARTBEAT_MS ?? 15000);
const HOST_GRACE_MS = Number(process.env.LSS_HOST_GRACE_MS ?? 30000);
const ROOM_TTL_MS = Number(process.env.LSS_ROOM_TTL_MS ?? 30 * 60 * 1000);
const ROOM_SWEEP_MS = Number(process.env.LSS_ROOM_SWEEP_MS ?? 60000);

// ---------- Room model (server-private fields never sent to clients) ----------
interface Player {
  id: string;
  nickname: string;
  sessionToken: string; // private
  connected: boolean;
  socket: WebSocket | null;
  alive: boolean; // false once eliminated (spectator-voter)
}

interface RoundRecord {
  round: number;
  prompt: string;
  // SERVER-ONLY author mapping, kept for the Step 4 results screen.
  drawings: Map<string, { authorId: string; authorNickname: string; strokes: Stroke[] }>;
  eliminatedId: string; // "" in the final round
  winnerId: string; // "" except the final round
  isFinal: boolean;
  votes: Map<string, number>; // drawingId -> deciding-vote count
}

interface Room {
  code: string;
  phase: Phase;
  minPlayers: MinPlayers;
  hostId: string;
  players: Map<string, Player>;
  kickedTokens: Set<string>; // session tokens barred from rejoining
  kickedNicknames: Set<string>; // lowercased nicknames barred from rejoining
  round: number;
  prompt: string | null;
  deadlineEpochMs: number | null;
  // SERVER-ONLY author mapping. Clients only ever see { drawingId, strokes }.
  drawings: Map<string, { authorId: string; authorNickname: string; strokes: Stroke[] }>;
  submittedBy: Set<string>; // playerIds who have submitted this round
  drawingTotal: number; // alive players expected to draw this round
  collecting: boolean;
  // Voting (server-private tallies; clients see counts of voters only)
  votingDrawingIds: string[]; // eligible drawings, in shuffled display order
  votes: Map<string, string>; // voterId -> drawingId
  isRevote: boolean;
  isFinal: boolean; // current round is the final (vote for BEST)
  reveal: RevealPayload | null;
  results: ResultsPayload | null;
  history: RoundRecord[];
  drawTimer: ReturnType<typeof setTimeout> | null;
  collectTimer: ReturnType<typeof setTimeout> | null;
  voteTimer: ReturnType<typeof setTimeout> | null;
  revealTimer: ReturnType<typeof setTimeout> | null;
  // Kick vote (Step 5). Eligible voters are snapshotted at vote start:
  // connected players other than the target, alive + eliminated both count.
  kickVote: {
    targetId: string; initiatorId: string; reason: KickReason;
    deadlineEpochMs: number; eligibleIds: Set<string>;
    votes: Map<string, boolean>; needed: number;
  } | null;
  kickTimer: ReturnType<typeof setTimeout> | null;
  kickCooldownUntil: number;
  // Disconnect polish
  hostGraceTimer: ReturnType<typeof setTimeout> | null;
  hostAwaySince: number | null;
  allAwaySince: number | null; // when the last connected player went away
  lastActivityAt: number;
}

const rooms = new Map<string, Room>();
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no confusing 0/O/1/I/L

function makeCode(): string {
  let code = "";
  do {
    code = Array.from({ length: 5 }, () =>
      CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)],
    ).join("");
  } while (rooms.has(code));
  return code;
}

const alivePlayers = (room: Room) =>
  [...room.players.values()].filter((p) => p.alive);

function publicState(room: Room): RoomState {
  const players = [...room.players.values()].map((p) => ({
    id: p.id,
    nickname: p.nickname,
    isHost: p.id === room.hostId,
    connected: p.connected,
    alive: p.alive,
  }));
  const inVoting = room.phase === "voting" || room.phase === "revote";
  return {
    code: room.code,
    phase: room.phase,
    minPlayers: room.minPlayers,
    maxPlayers: MAX_PLAYERS,
    players,
    hostId: room.hostId,
    canStart: room.phase === "lobby" && players.length >= room.minPlayers,
    round: room.round,
    prompt: room.prompt,
    deadlineEpochMs: room.deadlineEpochMs,
    serverNowEpochMs: Date.now(),
    submittedCount: room.submittedBy.size,
    drawingTotal: room.phase === "lobby" ? 0 : room.drawingTotal,
    votedCount: inVoting ? room.votes.size : 0,
    votingTotal: inVoting ? room.players.size : 0,
    aliveCount: alivePlayers(room).length,
    isFinal: room.isFinal,
    kickVote: kickVoteState(room),
  };
}

function kickVoteState(room: Room): KickVoteState | null {
  const kv = room.kickVote;
  if (!kv) return null;
  const target = room.players.get(kv.targetId);
  const initiator = room.players.get(kv.initiatorId);
  let yesCount = 0, noCount = 0;
  for (const v of kv.votes.values()) v ? yesCount++ : noCount++;
  return {
    targetId: kv.targetId,
    targetNickname: target?.nickname ?? "Someone",
    initiatorNickname: initiator?.nickname ?? "Someone",
    reason: kv.reason,
    deadlineEpochMs: kv.deadlineEpochMs,
    yesCount, noCount,
    needed: kv.needed,
    eligibleCount: kv.eligibleIds.size,
  };
}

function send(socket: WebSocket, msg: ServerMessage) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}
function broadcast(room: Room) {
  const state = publicState(room);
  for (const p of room.players.values())
    if (p.socket)
      send(p.socket, {
        type: "room-state",
        state,
        youSubmitted: room.submittedBy.has(p.id),
        yourVoteDrawingId: room.votes.get(p.id) ?? null,
        yourKickVote: room.kickVote?.votes.get(p.id) ?? null,
        canKickVote: room.kickVote?.eligibleIds.has(p.id) ?? false,
      });
}

// Toast for everyone in the room (optionally excluding one player).
function notice(room: Room, message: string, exceptId?: string) {
  for (const p of room.players.values())
    if (p.socket && p.id !== exceptId) send(p.socket, { type: "notice", message });
}

function clearRoomTimers(room: Room) {
  for (const t of [room.drawTimer, room.collectTimer, room.voteTimer,
                   room.revealTimer, room.kickTimer, room.hostGraceTimer])
    if (t) clearTimeout(t);
  room.drawTimer = room.collectTimer = room.voteTimer = null;
  room.revealTimer = room.kickTimer = room.hostGraceTimer = null;
}

function anonymousDrawings(room: Room, ids: string[]): AnonymousDrawing[] {
  return ids
    .filter((id) => room.drawings.has(id))
    .map((drawingId) => ({ drawingId, strokes: room.drawings.get(drawingId)!.strokes }));
}

function votingPayload(room: Room): VotingPayload {
  return {
    round: room.round,
    prompt: room.prompt ?? "",
    drawings: anonymousDrawings(room, room.votingDrawingIds),
    isRevote: room.isRevote,
    isFinal: room.isFinal,
  };
}

function ownDrawingId(room: Room, playerId: string): string | null {
  for (const [drawingId, d] of room.drawings)
    if (d.authorId === playerId) return drawingId;
  return null;
}

// ---- Drawing round ----
function sanitizeStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw)) return [];
  const out: Stroke[] = [];
  let totalPoints = 0;
  for (const item of raw.slice(0, 500)) {
    if (!item || typeof item !== "object") continue;
    const st = item as Record<string, unknown>;
    const tool = st.tool === "eraser" ? "eraser" : "brush";
    const color = typeof st.color === "string" && /^#[0-9a-fA-F]{6}$/.test(st.color)
      ? st.color : "#0d1b2a";
    const size = Math.min(0.08, Math.max(0.002, Number(st.size) || 0.012));
    const points: { x: number; y: number }[] = [];
    if (Array.isArray(st.points)) {
      for (const pt of st.points.slice(0, 5000)) {
        if (totalPoints >= 20000) break;
        const q = pt as Record<string, unknown>;
        const x = Number(q?.x), y = Number(q?.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        points.push({ x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) });
        totalPoints++;
      }
    }
    if (points.length) out.push({ tool, color, size, points });
  }
  return out;
}

function pickPrompt(room: Room): string {
  let prompt = room.prompt;
  while (prompt === room.prompt)
    prompt = PROMPTS[Math.floor(Math.random() * PROMPTS.length)];
  return prompt!;
}

function startDrawingRound(room: Room, isFinal = false) {
  room.round += 1;
  room.phase = "drawing";
  room.prompt = pickPrompt(room);
  room.deadlineEpochMs = Date.now() + DRAW_MS;
  room.drawings = new Map();
  room.submittedBy = new Set();
  room.drawingTotal = alivePlayers(room).length; // eliminated players spectate
  room.collecting = false;
  room.votingDrawingIds = [];
  room.votes = new Map();
  room.isRevote = false;
  room.isFinal = isFinal;
  room.reveal = null;
  room.results = null;
  if (room.drawTimer) clearTimeout(room.drawTimer);
  if (room.voteTimer) clearTimeout(room.voteTimer);
  if (room.revealTimer) clearTimeout(room.revealTimer);
  if (room.collectTimer) clearTimeout(room.collectTimer);
  room.drawTimer = setTimeout(() => beginCollect(room), DRAW_MS);
  broadcast(room);
}

function beginCollect(room: Room) {
  if (room.phase !== "drawing" || room.collecting) return;
  room.collecting = true;
  // Ask alive players who haven't submitted to send current strokes now.
  for (const p of alivePlayers(room))
    if (p.socket && !room.submittedBy.has(p.id))
      send(p.socket, { type: "collect-drawings", round: room.round });
  room.collectTimer = setTimeout(() => finishDrawing(room), COLLECT_GRACE_MS);
  broadcast(room);
}

function finishDrawing(room: Room) {
  if (room.phase !== "drawing") return;
  if (room.drawTimer) clearTimeout(room.drawTimer);
  if (room.collectTimer) clearTimeout(room.collectTimer);
  // Alive players who never submitted (disconnected / no reply) get a blank.
  for (const p of alivePlayers(room)) {
    if (!room.submittedBy.has(p.id)) {
      room.drawings.set(randomUUID(), { authorId: p.id, authorNickname: p.nickname, strokes: [] });
      room.submittedBy.add(p.id);
    }
  }
  room.collecting = false;
  // Shuffled anonymous order, fixed for the whole vote (and reconnects).
  const ids = [...room.drawings.keys()].sort(() => Math.random() - 0.5);
  startVoting(room, ids, false);
}

function maybeFinishDrawingEarly(room: Room) {
  if (room.phase === "drawing" && room.drawingTotal > 0 &&
      room.submittedBy.size >= room.drawingTotal)
    finishDrawing(room);
}

// ---- Voting / elimination ----
function startVoting(room: Room, drawingIds: string[], isRevote: boolean) {
  room.phase = isRevote ? "revote" : "voting";
  room.isRevote = isRevote;
  room.votingDrawingIds = drawingIds;
  room.votes = new Map();
  room.deadlineEpochMs = Date.now() + (isRevote ? REVOTE_MS : VOTE_MS);
  if (room.voteTimer) clearTimeout(room.voteTimer);
  room.voteTimer = setTimeout(() => resolveVotes(room), isRevote ? REVOTE_MS : VOTE_MS);
  const payload = votingPayload(room);
  for (const p of room.players.values())
    if (p.socket) send(p.socket, { type: "voting-started", ...payload });
  broadcast(room);
}

function resolveVotes(room: Room) {
  if (room.phase !== "voting" && room.phase !== "revote") return;
  if (room.voteTimer) clearTimeout(room.voteTimer);
  if (room.votingDrawingIds.length === 0) {
    // Every drawing was removed (kicks/leaves) — never freeze.
    const alive = alivePlayers(room);
    if (alive.length <= 1) return finishWithWinner(room, alive[0] ?? null);
    return startDrawingRound(room, alive.length <= 3);
  }

  const tally = new Map<string, number>(room.votingDrawingIds.map((id) => [id, 0]));
  for (const drawingId of room.votes.values())
    if (tally.has(drawingId)) tally.set(drawingId, tally.get(drawingId)! + 1);
  const max = Math.max(0, ...tally.values());
  const tied = room.votingDrawingIds.filter((id) => tally.get(id) === max);

  // Tie on the first vote -> revote between the tied drawings only.
  if (tied.length > 1 && !room.isRevote) {
    return startVoting(room, tied, true);
  }

  // Still tied after a revote -> server picks randomly among the tied.
  const randomTiebreak = tied.length > 1;
  if (room.isFinal) return resolveFinal(room, tied, tally, randomTiebreak);
  const eliminatedDrawingId = tied[Math.floor(Math.random() * tied.length)];
  const eliminated = room.drawings.get(eliminatedDrawingId);
  const eliminatedPlayer = eliminated ? room.players.get(eliminated.authorId) : undefined;
  if (eliminatedPlayer) eliminatedPlayer.alive = false; // spectator-voter now

  room.history.push({
    round: room.round,
    prompt: room.prompt ?? "",
    drawings: new Map(room.drawings),
    eliminatedId: eliminatedPlayer?.id ?? "",
    winnerId: "",
    isFinal: false,
    votes: tally,
  });

  const results = [...tally.entries()]
    .map(([drawingId, votes]) => ({
      drawingId,
      strokes: room.drawings.get(drawingId)?.strokes ?? [],
      votes,
      eliminated: drawingId === eliminatedDrawingId,
    }))
    .sort((a, b) => b.votes - a.votes);

  room.reveal = {
    round: room.round,
    prompt: room.prompt ?? "",
    eliminatedNickname: eliminatedPlayer?.nickname ?? "Someone",
    eliminatedDrawing: {
      drawingId: eliminatedDrawingId,
      strokes: eliminated?.strokes ?? [],
    },
    results,
    wasRevote: room.isRevote,
    randomTiebreak,
    aliveCount: alivePlayers(room).length,
  };
  room.phase = "reveal";
  room.deadlineEpochMs = Date.now() + REVEAL_MS;
  if (room.revealTimer) clearTimeout(room.revealTimer);
  room.revealTimer = setTimeout(() => advanceAfterReveal(room), REVEAL_MS);
  for (const p of room.players.values())
    if (p.socket) send(p.socket, { type: "reveal-started", ...room.reveal });
  broadcast(room);
}

function advanceAfterReveal(room: Room) {
  if (room.phase !== "reveal") return;
  if (room.revealTimer) clearTimeout(room.revealTimer);
  if (alivePlayers(room).length <= 1) {
    finishWithWinner(room, alivePlayers(room)[0] ?? null);
  } else if (alivePlayers(room).length <= 3) {
    startDrawingRound(room, true); // final: vote for the BEST
  } else {
    startDrawingRound(room);
  }
}

// Final vote resolved: winner + results gallery (authors revealed now).
function resolveFinal(
  room: Room, tied: string[], tally: Map<string, number>, randomTiebreak: boolean,
) {
  const winningDrawingId = tied[Math.floor(Math.random() * tied.length)];
  const winning = room.drawings.get(winningDrawingId);
  const winner = winning ? room.players.get(winning.authorId) : undefined;
  room.history.push({
    round: room.round,
    prompt: room.prompt ?? "",
    drawings: new Map(room.drawings),
    eliminatedId: "",
    winnerId: winner?.id ?? winning?.authorId ?? "",
    isFinal: true,
    votes: tally,
  });
  room.results = {
    winnerNickname: winner?.nickname ?? winning?.authorNickname ?? "Someone",
    winningDrawing: { drawingId: winningDrawingId, strokes: winning?.strokes ?? [] },
    wasRevote: room.isRevote,
    randomTiebreak,
    winReason: null,
    rounds: room.history.map((rec) => ({
      round: rec.round,
      prompt: rec.prompt,
      isFinal: rec.isFinal,
      drawings: [...rec.drawings.entries()]
        .map(([drawingId, d]) => ({
          drawingId,
          strokes: d.strokes,
          authorNickname: d.authorNickname,
          votes: rec.votes.get(drawingId) ?? 0,
          eliminated: d.authorId === rec.eliminatedId && rec.eliminatedId !== "",
          winner: drawingId === winningDrawingId,
        }))
        .sort((a, b) => b.votes - a.votes),
    })),
  };
  room.phase = "results";
  room.deadlineEpochMs = null;
  for (const p of room.players.values())
    if (p.socket) send(p.socket, { type: "results-started", ...room.results });
  broadcast(room);
}

// Game ends early: 0-1 alive left after kicks/leaves. Sole survivor wins;
// nobody left means no winner. Gallery keeps every recorded round.
function finishWithWinner(room: Room, winner: Player | null) {
  clearRoomTimers(room);
  room.kickVote = null;
  let winningDrawingId = winner ? ownDrawingId(room, winner.id) : null;
  if (room.phase !== "reveal" && room.phase !== "results" && room.round > 0) {
    // Current round isn't in history yet — record it as the final round.
    if (winner && !winningDrawingId) {
      winningDrawingId = randomUUID();
      room.drawings.set(winningDrawingId,
        { authorId: winner.id, authorNickname: winner.nickname, strokes: [] });
    }
    const tally = new Map<string, number>();
    for (const did of room.votes.values()) tally.set(did, (tally.get(did) ?? 0) + 1);
    room.history.push({
      round: room.round, prompt: room.prompt ?? "",
      drawings: new Map(room.drawings), eliminatedId: "",
      winnerId: winner?.id ?? "", isFinal: true, votes: tally,
    });
  }
  if (winner && !winningDrawingId) {
    // Winner's drawing is in an earlier recorded round (e.g. after reveal).
    for (const rec of [...room.history].reverse())
      for (const [did, d] of rec.drawings)
        if (d.authorId === winner.id) { winningDrawingId = did; break; }
  }
  const winningStrokes = winningDrawingId
    ? room.drawings.get(winningDrawingId)?.strokes ??
      room.history.flatMap((r) => [...r.drawings.entries()])
        .find(([did]) => did === winningDrawingId)?.[1].strokes ?? []
    : [];
  room.results = {
    winnerNickname: winner?.nickname ?? "No one",
    winningDrawing: { drawingId: winningDrawingId ?? randomUUID(), strokes: winningStrokes },
    wasRevote: room.isRevote,
    randomTiebreak: false,
    winReason: winner
      ? "🏆 Last sketch standing — everyone else was kicked or left."
      : "Everyone left or was kicked — no winner this time.",
    rounds: room.history.map((rec) => ({
      round: rec.round, prompt: rec.prompt, isFinal: rec.isFinal,
      drawings: [...rec.drawings.entries()]
        .map(([drawingId, d]) => ({
          drawingId, strokes: d.strokes, authorNickname: d.authorNickname,
          votes: rec.votes.get(drawingId) ?? 0,
          eliminated: d.authorId === rec.eliminatedId && rec.eliminatedId !== "",
          winner: drawingId === winningDrawingId,
        }))
        .sort((a, b) => b.votes - a.votes),
    })),
  };
  room.phase = "results";
  room.deadlineEpochMs = null;
  for (const pl of room.players.values())
    if (pl.socket) send(pl.socket, { type: "results-started", ...room.results });
  broadcast(room);
}

// ---- Kick voting (Step 5) ----
// Eligible voters: connected players other than the target, snapshotted at
// vote start; alive + eliminated both count ("other active players").
// Needed yes votes: more than half of eligible, minimum 3.
function startKickVote(room: Room, initiator: Player, target: Player, reason: KickReason) {
  const eligibleIds = new Set(
    [...room.players.values()].filter((pl) => pl.connected && pl.id !== target.id)
      .map((pl) => pl.id));
  const needed = Math.max(3, Math.floor(eligibleIds.size / 2) + 1);
  room.kickVote = {
    targetId: target.id, initiatorId: initiator.id, reason,
    deadlineEpochMs: Date.now() + KICK_VOTE_MS,
    eligibleIds, votes: new Map([[initiator.id, true]]), needed, // initiator = yes
  };
  if (room.kickTimer) clearTimeout(room.kickTimer);
  room.kickTimer = setTimeout(() => endKickVote(room, false), KICK_VOTE_MS);
  const state = kickVoteState(room)!;
  for (const pl of room.players.values())
    if (pl.socket) send(pl.socket, { type: "kick-vote-started", kickVote: state });
  broadcast(room);
}

function endKickVote(room: Room, passed: boolean) {
  const kv = room.kickVote;
  if (!kv) return;
  if (room.kickTimer) clearTimeout(room.kickTimer);
  room.kickTimer = null;
  room.kickVote = null;
  const target = room.players.get(kv.targetId);
  for (const pl of room.players.values())
    if (pl.socket) send(pl.socket, {
      type: "kick-vote-ended", passed,
      targetNickname: target?.nickname ?? "Someone", reason: kv.reason,
    });
  if (!passed) {
    room.kickCooldownUntil = Date.now() + KICK_COOLDOWN_MS;
    notice(room, `🚫 Kick vote failed — ${target?.nickname ?? "they"} stays.`);
    return broadcast(room);
  }
  if (!target) return broadcast(room);
  room.kickedTokens.add(target.sessionToken);
  room.kickedNicknames.add(target.nickname.toLowerCase());
  removePlayer(room, target);
  if (target.socket) {
    send(target.socket, { type: "kicked",
      reason: `Players voted to kick you (${KICK_REASONS[kv.reason].toLowerCase()}).` });
    target.socket.close();
  }
  notice(room, `🚫 ${target.nickname} was kicked (${KICK_REASONS[kv.reason].toLowerCase()}).`);
  afterPlayerRemoved(room, target);
}

// After each cast vote / eligibility change: pass, fail early, or keep waiting.
function checkKickVote(room: Room) {
  const kv = room.kickVote;
  if (!kv) return;
  let yes = 0;
  for (const v of kv.votes.values()) if (v) yes++;
  const unvoted = kv.eligibleIds.size - kv.votes.size;
  if (yes >= kv.needed) return endKickVote(room, true);
  if (yes + unvoted < kv.needed) return endKickVote(room, false); // impossible now
  broadcast(room);
}

function cancelKickVote(room: Room, message: string) {
  if (!room.kickVote) return;
  if (room.kickTimer) clearTimeout(room.kickTimer);
  room.kickTimer = null;
  room.kickVote = null;
  notice(room, message);
}

// Consequences of a player leaving/being kicked mid-game. Never freezes:
// drawing/voting continue with whoever remains; dropping to 3 alive makes
// the current drawing round the final (vote BEST) or restarts as a fresh
// final if a weakest-vote was already open; 2 alive plays a 2-player final;
// 1 alive wins immediately.
function afterPlayerRemoved(room: Room, removed: Player) {
  if (room.players.size === 0) {
    clearRoomTimers(room);
    rooms.delete(room.code);
    return;
  }
  const inGame = room.phase === "drawing" || room.phase === "voting" ||
    room.phase === "revote" || room.phase === "reveal";
  const alive = alivePlayers(room);
  if (inGame && alive.length <= 1) return finishWithWinner(room, alive[0] ?? null);
  if (!room.isFinal && alive.length <= 3 && alive.length >= 2) {
    if (room.phase === "drawing") {
      room.isFinal = true; // this round becomes the final: vote for the BEST
      notice(room, "🏆 Only " + alive.length + " left — this is now the FINAL round. Best drawing wins!");
      broadcast(room);
      return maybeFinishDrawingEarly(room);
    }
    if (room.phase === "voting" || room.phase === "revote") {
      notice(room, "🏆 Only " + alive.length + " left — starting the FINAL round. Best drawing wins!");
      return startDrawingRound(room, true);
    }
    // reveal: advanceAfterReveal already goes to the final at <=3 alive.
  }
  if ((room.phase === "voting" || room.phase === "revote")) {
    if (room.phase === "revote" && room.votingDrawingIds.length === 1)
      return resolveVotes(room); // sole tied candidate left: decided now
    // Refresh everyone's anonymous grid (removed drawing/votes are gone).
    const payload = votingPayload(room);
    for (const pl of room.players.values())
      if (pl.socket) send(pl.socket, { type: "voting-started", ...payload });
  }
  broadcast(room);
  maybeFinishDrawingEarly(room);
  // Kick vote bookkeeping if someone else left during it (checked last so a
  // passing vote's own removal consequences run after this removal's).
  const kv = room.kickVote;
  if (kv && rooms.has(room.code)) {
    if (kv.targetId === removed.id) {
      cancelKickVote(room, "🚫 Kick vote cancelled — they already left.");
      broadcast(room);
    } else if (kv.eligibleIds.delete(removed.id)) {
      kv.votes.delete(removed.id);
      kv.needed = Math.max(3, Math.floor(kv.eligibleIds.size / 2) + 1);
      if (kv.eligibleIds.size < 3) {
        cancelKickVote(room, "🚫 Kick vote cancelled — not enough players.");
        broadcast(room);
      } else checkKickVote(room);
    }
  }
}

// Play again: same room/players back to lobby. Kicked stay barred,
// minimum-players setting kept, all game state cleared.
function playAgain(room: Room) {
  clearRoomTimers(room);
  room.kickVote = null;
  room.kickCooldownUntil = 0;
  for (const p of room.players.values()) p.alive = true;
  room.phase = "lobby";
  room.round = 0;
  room.prompt = null;
  room.deadlineEpochMs = null;
  room.drawings = new Map();
  room.submittedBy = new Set();
  room.drawingTotal = 0;
  room.collecting = false;
  room.votingDrawingIds = [];
  room.votes = new Map();
  room.isRevote = false;
  room.isFinal = false;
  room.reveal = null;
  room.results = null;
  room.history = [];
  broadcast(room);
}

// Remove a player (kick/leave) and clean up their round footprint.
function removePlayer(room: Room, target: Player) {
  const wasAliveDrawer = target.alive && room.phase === "drawing";
  room.players.delete(target.id);
  if (wasAliveDrawer) room.drawingTotal = Math.max(0, room.drawingTotal - 1);
  room.submittedBy.delete(target.id);
  room.votes.delete(target.id);
  for (const [did, d] of room.drawings) {
    if (d.authorId === target.id) {
      room.drawings.delete(did);
      room.votingDrawingIds = room.votingDrawingIds.filter((id) => id !== did);
      for (const [voter, voted] of room.votes)
        if (voted === did) room.votes.delete(voter);
    }
  }
  if (room.players.size > 0 && room.hostId === target.id) {
    const rest = [...room.players.values()];
    room.hostId = (rest.find((pl) => pl.connected) ?? rest[0]).id;
    room.hostAwaySince = null;
    if (room.hostGraceTimer) clearTimeout(room.hostGraceTimer);
    room.hostGraceTimer = null;
    const newHost = room.players.get(room.hostId);
    if (newHost) notice(room, `👑 ${newHost.nickname} is now the host.`);
  }
}

// Host disconnected: transfer after the grace period if still away and
// someone else is connected. Reconnecting in time cancels the transfer.
function scheduleHostGrace(room: Room) {
  if (room.hostGraceTimer) clearTimeout(room.hostGraceTimer);
  room.hostGraceTimer = setTimeout(() => checkHostGrace(room), HOST_GRACE_MS);
}
function checkHostGrace(room: Room) {
  const host = room.players.get(room.hostId);
  if (!host || host.connected || room.hostAwaySince === null) return;
  if (Date.now() - room.hostAwaySince < HOST_GRACE_MS) return scheduleHostGrace(room);
  const candidate = [...room.players.values()].find((pl) => pl.connected);
  if (!candidate) return; // nobody to transfer to; checked again on reconnect
  room.hostId = candidate.id;
  room.hostAwaySince = null;
  room.hostGraceTimer = null;
  notice(room, `👑 Host was away — ${candidate.nickname} is now the host.`);
  broadcast(room);
}

function fail(socket: WebSocket, message: string) {
  send(socket, { type: "error", message });
}

function cleanNickname(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ");
  return name.length >= 1 && name.length <= 16 ? name : null;
}

function addPlayer(room: Room, nickname: string, socket: WebSocket): Player {
  const player: Player = {
    id: randomUUID(),
    nickname,
    sessionToken: randomBytes(24).toString("hex"),
    connected: true,
    socket,
    alive: true,
  };
  room.players.set(player.id, player);
  return player;
}

// ---------- HTTP: serve built client if present (production single-port) ----------
const clientDist = join(process.cwd(), "client", "dist");
const MIME: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
};
const httpServer = createServer(async (req, res) => {
  const urlPath = (req.url ?? "/").split("?")[0];
  if (urlPath === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }
  if (existsSync(clientDist)) {
    const rel = normalize(urlPath === "/" ? "index.html" : urlPath.slice(1));
    const file = join(clientDist, rel);
    if (file.startsWith(clientDist)) {
      try {
        const data = await readFile(file);
        res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
        return res.end(data);
      } catch { /* fall through to index */ }
    }
    try {
      const data = await readFile(join(clientDist, "index.html"));
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(data);
    } catch { /* no build yet */ }
  }
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("Last Sketch Standing server running. Build the client (npm run build) or use npm run dev.");
});

// ---------- WebSocket game logic ----------
const wss = new WebSocketServer({ server: httpServer });

// Heartbeat: ping every socket; one that misses a pong is dead — terminate
// it so the close handler marks the player away instead of hanging forever.
if (HEARTBEAT_MS > 0) {
  const beat = setInterval(() => {
    for (const socket of wss.clients) {
      const s = socket as WebSocket & { isAlive?: boolean };
      if (s.isAlive === false) { s.terminate(); continue; }
      s.isAlive = false;
      s.ping();
    }
  }, HEARTBEAT_MS);
  beat.unref();
}

// Room cleanup: empty rooms and rooms where everyone has been away longer
// than the TTL are deleted (timers cleared).
if (ROOM_SWEEP_MS > 0) {
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const room of [...rooms.values()]) {
      const abandoned = room.players.size === 0 ||
        (room.allAwaySince !== null && now - room.allAwaySince > ROOM_TTL_MS &&
         ![...room.players.values()].some((pl) => pl.connected));
      if (abandoned) { clearRoomTimers(room); rooms.delete(room.code); }
    }
  }, ROOM_SWEEP_MS);
  sweep.unref();
}

wss.on("connection", (socket) => {
  let room: Room | null = null;
  let player: Player | null = null;
  (socket as WebSocket & { isAlive?: boolean }).isAlive = true;
  socket.on("pong", () => { (socket as WebSocket & { isAlive?: boolean }).isAlive = true; });

  const joined = (r: Room, p: Player, isReconnect = false) => {
    room = r; player = p;
    r.allAwaySince = null;
    r.lastActivityAt = Date.now();
    if (p.id === r.hostId) { // host back in time: cancel grace transfer
      r.hostAwaySince = null;
      if (r.hostGraceTimer) clearTimeout(r.hostGraceTimer);
      r.hostGraceTimer = null;
    }
    send(socket, {
      type: "joined", code: r.code, playerId: p.id,
      sessionToken: p.sessionToken, state: publicState(r),
      youSubmitted: r.submittedBy.has(p.id),
      yourDrawingId: ownDrawingId(r, p.id),
      yourVoteDrawingId: r.votes.get(p.id) ?? null,
      yourKickVote: r.kickVote?.votes.get(p.id) ?? null,
      canKickVote: r.kickVote?.eligibleIds.has(p.id) ?? false,
      voting: r.phase === "voting" || r.phase === "revote" ? votingPayload(r) : null,
      reveal: r.phase === "reveal" ? r.reveal : null,
      results: r.phase === "results" ? r.results : null,
    });
    if (isReconnect) notice(r, `✅ ${p.nickname} reconnected.`, p.id);
    broadcast(r);
    checkHostGrace(r); // host may have been away past grace while all were gone
  };

  socket.on("message", (raw) => {
    let msg: ClientMessage;
    try { msg = JSON.parse(String(raw)); } catch { return fail(socket, "Bad message."); }
    if (room) room.lastActivityAt = Date.now();

    switch (msg.type) {
      case "create-room": {
        const nickname = cleanNickname(msg.nickname);
        if (!nickname) return fail(socket, "Enter a nickname (1–16 characters).");
        const r: Room = {
          code: makeCode(), phase: "lobby", minPlayers: 6, hostId: "",
          players: new Map(), kickedTokens: new Set(), kickedNicknames: new Set(),
          round: 0, prompt: null, deadlineEpochMs: null,
          drawings: new Map(), submittedBy: new Set(), drawingTotal: 0,
          collecting: false, votingDrawingIds: [], votes: new Map(),
          isRevote: false, isFinal: false, reveal: null, results: null, history: [],
          drawTimer: null, collectTimer: null, voteTimer: null, revealTimer: null,
          kickVote: null, kickTimer: null, kickCooldownUntil: 0,
          hostGraceTimer: null, hostAwaySince: null, allAwaySince: null,
          lastActivityAt: Date.now(),
        };
        const p = addPlayer(r, nickname, socket);
        r.hostId = p.id;
        rooms.set(r.code, r);
        return joined(r, p);
      }
      case "join-room": {
        const nickname = cleanNickname(msg.nickname);
        if (!nickname) return fail(socket, "Enter a nickname (1–16 characters).");
        const r = rooms.get(String(msg.code ?? "").trim().toUpperCase());
        if (!r) return fail(socket, "Room not found. Check the code.");
        if (r.kickedNicknames.has(nickname.toLowerCase()))
          return fail(socket, "You were kicked from this room and can't rejoin.");
        if (r.phase !== "lobby") return fail(socket, "That game has already started.");
        if ([...r.players.values()].some(
          (p) => p.nickname.toLowerCase() === nickname.toLowerCase()))
          return fail(socket, `Nickname "${nickname}" is already taken in this room. Pick another.`);
        if (r.players.size >= MAX_PLAYERS)
          return fail(socket, `Room is full (${MAX_PLAYERS} players max).`);
        return joined(r, addPlayer(r, nickname, socket));
      }
      case "reconnect": {
        const r = rooms.get(String(msg.code ?? "").trim().toUpperCase());
        if (!r) return fail(socket, "Room no longer exists.");
        if (r.kickedTokens.has(msg.sessionToken))
          return fail(socket, "You were kicked from this room and can't rejoin.");
        const p = [...r.players.values()].find((x) => x.sessionToken === msg.sessionToken);
        if (!p) return fail(socket, "Session not recognised. Join with the room code instead.");
        const stale = p.socket;
        p.connected = true;
        p.socket = socket;
        if (stale && stale !== socket) stale.close(); // old tab/socket replaced
        return joined(r, p, true);
      }
      case "set-min-players": {
        if (!room || !player) return fail(socket, "Join a room first.");
        if (player.id !== room.hostId) return fail(socket, "Only the host can change settings.");
        if (!MIN_PLAYERS_OPTIONS.includes(msg.minPlayers))
          return fail(socket, "Minimum players must be 4 (testing) or 6 (normal).");
        room.minPlayers = msg.minPlayers;
        return broadcast(room);
      }
      case "kick": {
        if (!room || !player) return fail(socket, "Join a room first.");
        if (player.id !== room.hostId) return fail(socket, "Only the host can kick in a private room.");
        const target = room.players.get(msg.playerId);
        if (!target) return fail(socket, "Player not found.");
        if (target.id === room.hostId) return fail(socket, "The host can't kick themselves.");
        room.kickedTokens.add(target.sessionToken);
        room.kickedNicknames.add(target.nickname.toLowerCase());
        removePlayer(room, target);
        if (target.socket) {
          send(target.socket, { type: "kicked", reason: "The host removed you from the room." });
          target.socket.close();
        }
        notice(room, `🚫 ${target.nickname} was kicked by the host.`);
        return afterPlayerRemoved(room, target);
      }
      case "start-kick-vote": {
        if (!room || !player) return fail(socket, "Join a room first.");
        if (room.phase === "lobby")
          return fail(socket, "In the lobby the host kicks directly — kick votes start once the game does.");
        if (room.kickVote) return fail(socket, "A kick vote is already running.");
        const cooldownLeft = room.kickCooldownUntil - Date.now();
        if (cooldownLeft > 0)
          return fail(socket, `Kick votes are on cooldown — try again in ${Math.ceil(cooldownLeft / 1000)}s.`);
        if (!(msg.reason in KICK_REASONS)) return fail(socket, "Pick a kick reason.");
        const target = room.players.get(msg.playerId);
        if (!target) return fail(socket, "Player not found.");
        if (target.id === player.id) return fail(socket, "You can't kick-vote yourself.");
        const eligible = [...room.players.values()]
          .filter((pl) => pl.connected && pl.id !== target.id).length;
        if (eligible < 3)
          return fail(socket, "Not enough active players for a kick vote (need at least 3 voters).");
        return startKickVote(room, player, target, msg.reason);
      }
      case "cast-kick-vote": {
        if (!room || !player) return fail(socket, "Join a room first.");
        const kv = room.kickVote;
        if (!kv) return fail(socket, "No kick vote is running.");
        if (kv.targetId === player.id) return fail(socket, "You can't vote in your own kick vote.");
        if (!kv.eligibleIds.has(player.id))
          return fail(socket, "You're not eligible in this kick vote.");
        kv.votes.set(player.id, msg.yes === true);
        return checkKickVote(room);
      }
      case "start-game": {
        if (!room || !player) return fail(socket, "Join a room first.");
        if (player.id !== room.hostId) return fail(socket, "Only the host can start the game.");
        if (room.players.size < room.minPlayers)
          return fail(socket, `Need at least ${room.minPlayers} players to start (you have ${room.players.size}).`);
        if (room.phase !== "lobby") return fail(socket, "The game has already started.");
        return startDrawingRound(room);
      }
      case "submit-drawing": {
        if (!room || !player) return fail(socket, "Join a room first.");
        if (room.phase !== "drawing") return fail(socket, "Not in a drawing round.");
        if (!player.alive)
          return fail(socket, "You're eliminated — you spectate and vote, but don't draw.");
        if (room.submittedBy.has(player.id)) {
          // Already locked in; re-ack their own drawingId.
          const existing = ownDrawingId(room, player.id);
          if (existing) send(socket, { type: "drawing-accepted", round: room.round, drawingId: existing });
          return;
        }
        const strokes = sanitizeStrokes(msg.strokes);
        const drawingId = randomUUID();
        room.drawings.set(drawingId, { authorId: player.id, authorNickname: player.nickname, strokes });
        room.submittedBy.add(player.id);
        send(socket, { type: "drawing-accepted", round: room.round, drawingId });
        broadcast(room);
        return maybeFinishDrawingEarly(room);
      }
      case "vote": {
        if (!room || !player) return fail(socket, "Join a room first.");
        if (room.phase !== "voting" && room.phase !== "revote")
          return fail(socket, "Voting isn't open right now.");
        if (!room.votingDrawingIds.includes(msg.drawingId))
          return fail(socket, "That drawing isn't in this vote.");
        // Author mapping never leaves the server; self-votes rejected here.
        if (room.drawings.get(msg.drawingId)?.authorId === player.id)
          return fail(socket, "You can't vote for your own drawing.");
        room.votes.set(player.id, msg.drawingId); // changing vote overwrites
        send(socket, { type: "vote-accepted", drawingId: msg.drawingId });
        return broadcast(room);
      }
      case "next-round": {
        if (!room || !player) return fail(socket, "Join a room first.");
        if (player.id !== room.hostId) return fail(socket, "Only the host can skip ahead.");
        if (room.phase !== "reveal") return fail(socket, "Nothing to skip right now.");
        return advanceAfterReveal(room);
      }
      case "play-again": {
        if (!room || !player) return fail(socket, "Join a room first.");
        if (player.id !== room.hostId) return fail(socket, "Only the host can start a new game.");
        if (room.phase !== "results") return fail(socket, "The game isn't finished yet.");
        return playAgain(room);
      }
      case "leave-room": {
        if (room && player) {
          const r = room, p = player;
          room = null; player = null;
          removePlayer(r, p);
          notice(r, `👋 ${p.nickname} left the room.`);
          afterPlayerRemoved(r, p); // deletes the room if it is now empty
        }
        return;
      }
      default:
        return fail(socket, "Unknown message.");
    }
  });

  socket.on("close", () => {
    if (room && player && room.players.get(player.id) === player &&
        player.socket === socket) {
      player.connected = false; // seat held; reconnect with session token
      player.socket = null;
      room.lastActivityAt = Date.now();
      if (![...room.players.values()].some((pl) => pl.connected))
        room.allAwaySince = Date.now();
      if (player.id === room.hostId) {
        room.hostAwaySince = Date.now();
        scheduleHostGrace(room);
      }
      notice(room, `📴 ${player.nickname} went away — seat held, game continues.`);
      broadcast(room);
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`Last Sketch Standing server on http://localhost:${PORT} (WebSocket on same port)`);
});
