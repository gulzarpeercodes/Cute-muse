// Last Sketch Standing — shared protocol (client + server).
//
// ARCHITECTURE RULES (do not break in later steps):
// 1. Anonymous drawings NEVER carry author IDs to clients. The server keeps
//    the drawingId -> authorId mapping privately. Clients only ever receive
//    a random drawingId + strokes. The single exception is a player being
//    told their OWN drawingId (submission ack / their private joined
//    payload) so their client can mark "yours" — nobody is ever told which
//    drawing belongs to anyone else. Author is revealed by the server only
//    at elimination/results time, as a separate reveal message.
// 2. Reconnect uses a private session token issued by the server, never the
//    nickname. Nicknames are display-only and must be unique per room.
// 3. Server is authoritative for room state, settings, timers and votes.

export const MAX_PLAYERS = 8;
export const MIN_PLAYERS_OPTIONS = [4, 6] as const;
export type MinPlayers = (typeof MIN_PLAYERS_OPTIONS)[number];

export type Phase =
  | "lobby"
  | "drawing" // includes the final drawing round (RoomState.isFinal)
  | "voting" // vote weakest, or BEST in the final (VotingPayload.isFinal)
  | "revote"
  | "reveal"
  | "results";

export const DRAW_SECONDS = 90;
export const VOTE_SECONDS = 30;
export const REVOTE_SECONDS = 20;
export const REVEAL_SECONDS = 8;
export const KICK_VOTE_SECONDS = 20;
export const KICK_COOLDOWN_SECONDS = 30; // room-wide, after a failed kick vote

// Kick-vote reasons (Step 5). The target is always named by nickname only —
// kick UI never reveals which anonymous drawing belongs to whom.
export type KickReason = "wrote-name" | "cheating" | "offensive";
export const KICK_REASONS: Record<KickReason, string> = {
  "wrote-name": "Wrote their name",
  cheating: "Cheating",
  offensive: "Offensive",
};

// Public kick-vote state shown to everyone (banner). Counts only — who voted
// how is never sent; each player privately gets their own vote + eligibility.
export interface KickVoteState {
  targetId: string;
  targetNickname: string;
  initiatorNickname: string;
  reason: KickReason;
  deadlineEpochMs: number;
  yesCount: number;
  noCount: number;
  needed: number; // yes votes required: > half of other active players, min 3
  eligibleCount: number; // other active players (connected, alive + eliminated)
}

// ---- Drawing model (shared) ----
// Coordinates are normalised 0..1 so a drawing replays identically on any
// screen size. Size is a fraction of canvas width.
export interface StrokePoint { x: number; y: number }
export interface Stroke {
  tool: "brush" | "eraser";
  color: string; // hex, e.g. "#0d1b2a" (eraser ignores colour)
  size: number; // fraction of canvas width, e.g. 0.012
  points: StrokePoint[];
}
// What clients may ever see of a drawing: random id + strokes. NO author.
export interface AnonymousDrawing {
  drawingId: string;
  strokes: Stroke[];
}

// Voting payload: shuffled anonymous drawings only. No author IDs/names.
export interface VotingPayload {
  round: number;
  prompt: string;
  drawings: AnonymousDrawing[];
  isRevote: boolean; // true when only tied drawings are shown again
  isFinal: boolean; // true: vote for the BEST drawing (final round)
}

// Reveal payload: the eliminated player is named; every other drawing
// stays anonymous (drawingId + strokes + vote count only).
export interface RevealResult {
  drawingId: string;
  strokes: Stroke[];
  votes: number;
  eliminated: boolean; // true only for the eliminated player's drawing
}
export interface RevealPayload {
  round: number;
  prompt: string;
  eliminatedNickname: string;
  eliminatedDrawing: AnonymousDrawing;
  results: RevealResult[]; // sorted by votes, highest first
  wasRevote: boolean;
  randomTiebreak: boolean; // true if still tied after revote, picked at random
  aliveCount: number; // players still in after this elimination
}

// Results gallery: authors are revealed only now, after the game ends.
export interface GalleryDrawing {
  drawingId: string;
  strokes: Stroke[];
  authorNickname: string;
  votes: number; // votes in the deciding vote (revote counts if there was one)
  eliminated: boolean;
  winner: boolean;
}
export interface GalleryRound {
  round: number;
  prompt: string;
  isFinal: boolean;
  drawings: GalleryDrawing[]; // sorted by votes, highest first
}
export interface ResultsPayload {
  winnerNickname: string;
  winningDrawing: AnonymousDrawing;
  wasRevote: boolean;
  randomTiebreak: boolean; // still tied after revote, picked at random
  winReason?: string | null; // e.g. last player standing after kicks/leaves
  rounds: GalleryRound[]; // every round, in order, final round last
}

export interface PublicPlayer {
  id: string;
  nickname: string;
  isHost: boolean;
  connected: boolean;
  alive: boolean; // false once eliminated (spectator-voter: still votes)
}

export interface RoomState {
  code: string;
  phase: Phase;
  minPlayers: MinPlayers;
  maxPlayers: number;
  players: PublicPlayer[];
  hostId: string;
  canStart: boolean;
  round: number;
  prompt: string | null; // current prompt (drawing/voting/revote/reveal)
  deadlineEpochMs: number | null; // server-controlled phase deadline
  serverNowEpochMs: number; // for client clock-skew correction (display only)
  submittedCount: number;
  drawingTotal: number; // alive players expected to draw this round
  votedCount: number; // votes cast so far (no per-drawing tallies live)
  votingTotal: number; // players who may vote (alive + eliminated)
  aliveCount: number;
  isFinal: boolean; // current drawing/voting round is the final (3 alive)
  kickVote: KickVoteState | null; // active kick vote, if any (Step 5)
}

// ---- Client -> Server ----
export type ClientMessage =
  | { type: "create-room"; nickname: string }
  | { type: "join-room"; nickname: string; code: string }
  | { type: "reconnect"; code: string; sessionToken: string }
  | { type: "set-min-players"; minPlayers: MinPlayers }
  | { type: "kick"; playerId: string } // host direct-kick (private room lobby)
  | { type: "start-kick-vote"; playerId: string; reason: KickReason }
  | { type: "cast-kick-vote"; yes: boolean }
  | { type: "start-game" }
  | { type: "submit-drawing"; strokes: Stroke[] }
  | { type: "vote"; drawingId: string } // vote weakest; may change until timer ends
  | { type: "next-round" } // host skips the reveal pause
  | { type: "play-again" } // host: results -> lobby, same players
  | { type: "leave-room" };

// ---- Server -> Client ----
export type ServerMessage =
  | {
      type: "joined";
      code: string;
      playerId: string;
      sessionToken: string; // private: only ever sent to that player
      state: RoomState;
      youSubmitted: boolean;
      yourDrawingId: string | null; // private: your own drawing only
      yourVoteDrawingId: string | null;
      yourKickVote: boolean | null; // private: your kick vote, if cast
      canKickVote: boolean; // private: are you eligible in the active kick vote
      voting: VotingPayload | null; // set when reconnecting into voting/revote
      reveal: RevealPayload | null; // set when reconnecting into reveal
      results: ResultsPayload | null; // set when reconnecting into results
    }
  | {
      type: "room-state";
      state: RoomState;
      youSubmitted: boolean;
      yourVoteDrawingId: string | null;
      yourKickVote: boolean | null;
      canKickVote: boolean;
    }
  // Transient toast for everyone in the room (away/back, host transfer, …).
  | { type: "notice"; message: string }
  | { type: "kick-vote-started"; kickVote: KickVoteState }
  | { type: "kick-vote-ended"; passed: boolean; targetNickname: string; reason: KickReason }
  // Server asks everyone still drawing to send their current strokes now.
  | { type: "collect-drawings"; round: number }
  // Private ack: tells a player their OWN drawingId (for the "yours" mark).
  | { type: "drawing-accepted"; round: number; drawingId: string }
  // Voting begins. Drawings are anonymous + shuffled: no author IDs, ever.
  | ({ type: "voting-started" } & VotingPayload)
  | { type: "vote-accepted"; drawingId: string }
  // Elimination reveal. Only the eliminated player is named.
  | ({ type: "reveal-started" } & RevealPayload)
  // Game over: winner + full gallery with authors now revealed.
  | ({ type: "results-started" } & ResultsPayload)
  | { type: "kicked"; reason: string }
  | { type: "error"; message: string };
