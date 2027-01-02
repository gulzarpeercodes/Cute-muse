import "./style.css";
import {
  KICK_REASONS,
  type AnonymousDrawing, type ClientMessage, type KickReason, type MinPlayers,
  type ResultsPayload, type RevealPayload, type RoomState, type ServerMessage,
  type Stroke,
} from "../../shared/protocol";

const app = document.getElementById("app")!;
const SESSION_KEY = "lss-session"; // { code, sessionToken } — private, never shown

let ws: WebSocket | null = null;
let myId = "";
let state: RoomState | null = null;
let notice = "";
let youSubmitted = false;
// Voting/reveal state. Drawings are anonymous; myDrawingId is only ever my
// own (from the server's private ack), used to mark "yours".
let votingDrawings: AnonymousDrawing[] = [];
let isRevote = false;
let revealData: RevealPayload | null = null;
let resultsData: ResultsPayload | null = null;
let isFinalVote = false; // final round: vote for the BEST
let galleryIndex = 0; // thumbnail counter while rendering the gallery
let myDrawingId: string | null = null;
let myVote: string | null = null;
let myKickVote: boolean | null = null;
let canKickVote = false;
let intentionalClose = false; // kicked/left: don't auto-reconnect
let wasDisconnected = false;
let reconnectDelayMs = 1000;

// ---- Drawing state (kept across re-renders; persisted per room+round) ----
let strokes: Stroke[] = [];
let currentStroke: Stroke | null = null;
let tool: "brush" | "eraser" = "brush";
let colour = "#0d1b2a";
let brushSize = 0.012;
let drawingKey = ""; // localStorage key for in-progress strokes
let countdownTimer: ReturnType<typeof setInterval> | null = null;
let clockOffsetMs = 0; // serverNow - clientNow, for display countdown only

const COLOURS = ["#0d1b2a", "#e63946", "#f4845f", "#f2cc8f", "#2a9d8f",
  "#415a77", "#778da9", "#7b5ea7", "#e07a9a", "#ffffff"];
const SIZES: Array<[string, number]> = [["S", 0.006], ["M", 0.012], ["L", 0.024], ["XL", 0.045]];

// ---- Overlays (outside #app so canvas re-renders never disturb them) ----
const overlay = (id: string) => {
  const el = document.createElement("div");
  el.id = id; el.hidden = true;
  document.body.appendChild(el);
  return el;
};
const toastEl = overlay("toast");
const kickBannerEl = overlay("kickBanner");
const kickPanelEl = overlay("kickPanel");
const connEl = overlay("connOverlay");
connEl.innerHTML = `<div class="connCard">📴 Connection lost<br><span>Reconnecting… your seat is held.</span></div>`;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
function toast(message: string) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 4500);
}
let kickBannerSig = "";
let kickCountdown: ReturnType<typeof setInterval> | null = null;
function updateKickBanner() {
  const kv = state?.kickVote;
  if (!kv) {
    kickBannerEl.hidden = true; kickBannerSig = "";
    if (kickCountdown) { clearInterval(kickCountdown); kickCountdown = null; }
    return;
  }
  const sig = [kv.targetId, kv.yesCount, kv.noCount, kv.needed, myKickVote, canKickVote].join("|");
  if (sig === kickBannerSig) return;
  kickBannerSig = sig;
  const iAmTarget = kv.targetId === myId;
  kickBannerEl.innerHTML = `
    <div class="kickTitle">🚫 Kick ${esc(kv.targetNickname)}?
      <span class="kickReason">Reason: ${esc(KICK_REASONS[kv.reason])} · started by ${esc(kv.initiatorNickname)}</span></div>
    <div class="kickCounts">Yes ${kv.yesCount} · No ${kv.noCount} · needs ${kv.needed} yes
      · <span id="kickSecs">--</span>s left</div>
    ${iAmTarget ? `<div class="kickReason">Players are voting on kicking you…</div>`
      : canKickVote ? `<div class="kickBtns">
          <button id="kickYes" class="${myKickVote === true ? "primary" : ""}">Yes, kick</button>
          <button id="kickNo" class="${myKickVote === false ? "primary" : ""}">No, keep</button>
        </div>`
      : `<div class="kickReason">You can't vote in this one.</div>`}`;
  kickBannerEl.hidden = false;
  const yes = document.getElementById("kickYes");
  const no = document.getElementById("kickNo");
  if (yes) yes.onclick = () => send({ type: "cast-kick-vote", yes: true });
  if (no) no.onclick = () => send({ type: "cast-kick-vote", yes: false });
  if (kickCountdown) clearInterval(kickCountdown);
  const tick = () => {
    const el = document.getElementById("kickSecs");
    if (el && state?.kickVote)
      el.textContent = String(Math.max(0,
        Math.ceil((state.kickVote.deadlineEpochMs - (Date.now() + clockOffsetMs)) / 1000)));
  };
  tick();
  kickCountdown = setInterval(tick, 250);
}
function openKickPanel() {
  if (!state) return;
  const others = state.players.filter((pl) => pl.id !== myId);
  kickPanelEl.innerHTML = `
    <div class="connCard kickCard">
      <h2>🚫 Vote to kick</h2>
      <p class="sub">Needs more than half of the other active players (minimum 3 yes).
        Kicked players can't rejoin.</p>
      <label>Reason
        <select id="kickReasonSel">
          ${Object.entries(KICK_REASONS).map(([v, label]) =>
            `<option value="${v}">${label}</option>`).join("")}
        </select>
      </label>
      ${others.map((pl) => `
        <button class="kickTarget" data-kickvote="${pl.id}">
          Kick ${esc(pl.nickname)}${pl.alive ? "" : " 👻"}${pl.connected ? "" : " — away"}
        </button>`).join("")}
      <button id="kickPanelClose" class="ghost">Cancel</button>
    </div>`;
  kickPanelEl.hidden = false;
  kickPanelEl.querySelectorAll<HTMLButtonElement>("[data-kickvote]").forEach((b) => {
    b.onclick = () => {
      const reason = (document.getElementById("kickReasonSel") as HTMLSelectElement)
        .value as KickReason;
      send({ type: "start-kick-vote", playerId: b.dataset.kickvote!, reason });
      kickPanelEl.hidden = true;
    };
  });
  document.getElementById("kickPanelClose")!.onclick = () => { kickPanelEl.hidden = true; };
}
const kickButtonHtml = () =>
  state && state.phase !== "lobby" && !state.kickVote
    ? `<button id="kickVoteBtn" class="ghost">🚫 Vote to kick a player</button>` : "";
function bindKickButton() {
  const b = document.getElementById("kickVoteBtn");
  if (b) b.onclick = openKickPanel;
}
const awaySummary = () => {
  const away = state?.players.filter((pl) => !pl.connected) ?? [];
  return away.length ? `📴 Away: ${away.map((pl) => pl.nickname).join(", ")}` : "";
};

function serverUrl(): string {
  const { protocol, hostname, port } = location;
  const wsPort = port === "5173" ? "8787" : port;
  return `${protocol === "https:" ? "wss" : "ws"}://${hostname}${wsPort ? `:${wsPort}` : ""}`;
}

function connect(onOpen: () => void) {
  intentionalClose = false;
  const old = ws;
  ws = new WebSocket(serverUrl());
  const mine = ws;
  if (old && old !== mine) old.close();
  ws.onopen = () => { reconnectDelayMs = 1000; onOpen(); };
  ws.onmessage = (ev) => handle(JSON.parse(ev.data) as ServerMessage);
  ws.onclose = () => {
    if (ws !== mine || intentionalClose) return;
    if (state && localStorage.getItem(SESSION_KEY)) {
      wasDisconnected = true;
      connEl.hidden = false; // overlay; canvas/game state stays underneath
      setTimeout(reconnect, reconnectDelayMs);
      reconnectDelayMs = Math.min(5000, reconnectDelayMs * 2);
    } else if (state) {
      notice = "Connection lost.";
      render();
    }
  };
}
function closeIntentionally() {
  intentionalClose = true;
  connEl.hidden = true;
  kickBannerEl.hidden = true;
  kickPanelEl.hidden = true;
  ws?.close();
}
function send(msg: ClientMessage) { ws?.send(JSON.stringify(msg)); }

function handle(msg: ServerMessage) {
  if (msg.type === "joined") {
    myId = msg.playerId;
    state = msg.state;
    youSubmitted = msg.youSubmitted;
    myDrawingId = msg.yourDrawingId;
    myVote = msg.yourVoteDrawingId;
    myKickVote = msg.yourKickVote;
    canKickVote = msg.canKickVote;
    connEl.hidden = true;
    if (wasDisconnected) { toast("✅ Reconnected — you're back in."); wasDisconnected = false; }
    votingDrawings = msg.voting?.drawings ?? [];
    isRevote = msg.voting?.isRevote ?? false;
    isFinalVote = msg.voting?.isFinal ?? msg.state.isFinal;
    revealData = msg.reveal;
    resultsData = msg.results;
    notice = "";
    clockOffsetMs = msg.state.serverNowEpochMs - Date.now();
    localStorage.setItem(SESSION_KEY, JSON.stringify({ code: msg.code, sessionToken: msg.sessionToken }));
    restoreStrokes();
  } else if (msg.type === "room-state") {
    const prevPhase = state?.phase;
    const prevRound = state?.round;
    state = msg.state;
    youSubmitted = msg.youSubmitted;
    myVote = msg.yourVoteDrawingId;
    myKickVote = msg.yourKickVote;
    canKickVote = msg.canKickVote;
    clockOffsetMs = msg.state.serverNowEpochMs - Date.now();
    if (msg.state.phase === "drawing" && prevPhase !== "drawing") {
      // New round: clear last round's voting/reveal leftovers.
      if (msg.state.round !== prevRound) {
        myDrawingId = null; myVote = null;
        votingDrawings = []; revealData = null; resultsData = null;
        isRevote = false; isFinalVote = msg.state.isFinal;
      }
      restoreStrokes();
    }
    if (msg.state.phase === "lobby" && prevPhase !== "lobby") {
      // Play again: fresh lobby, clear last game's screens.
      myDrawingId = null; myVote = null; votingDrawings = [];
      revealData = null; resultsData = null; isRevote = false; isFinalVote = false;
      clearSavedStrokes();
    }
    updateKickBanner();
    // During drawing, update counters in place — never rebuild the canvas
    // (unless the round just became the final, so the label can change).
    if (msg.state.phase === "drawing" && document.getElementById("drawCanvas") &&
        msg.state.isFinal === isFinalVote) {
      updateDrawingHud();
      return;
    }
    if (msg.state.phase === "drawing") isFinalVote = msg.state.isFinal;
  } else if (msg.type === "collect-drawings") {
    // Time's up: auto-submit whatever is on the canvas.
    if (!youSubmitted) {
      send({ type: "submit-drawing", strokes });
      youSubmitted = true;
      updateDrawingHud();
    }
    return;
  } else if (msg.type === "drawing-accepted") {
    myDrawingId = msg.drawingId; // my own drawing only, for the "yours" mark
    return;
  } else if (msg.type === "voting-started") {
    votingDrawings = msg.drawings;
    isRevote = msg.isRevote;
    isFinalVote = msg.isFinal;
    myVote = null;
    clearSavedStrokes();
    return; // room-state (voting/revote) follows and renders the grid
  } else if (msg.type === "vote-accepted") {
    myVote = msg.drawingId;
    return; // room-state broadcast follows with the voted count
  } else if (msg.type === "reveal-started") {
    revealData = msg;
    return; // room-state (reveal) follows and renders it
  } else if (msg.type === "results-started") {
    resultsData = msg;
    return; // room-state (results) follows and renders it
  } else if (msg.type === "notice") {
    toast(msg.message);
    return;
  } else if (msg.type === "kick-vote-started") {
    return; // room-state follows with the banner state
  } else if (msg.type === "kick-vote-ended") {
    toast(msg.passed
      ? `🚫 ${msg.targetNickname} was kicked (${KICK_REASONS[msg.reason].toLowerCase()}).`
      : `🚫 Kick vote failed — ${msg.targetNickname} stays.`);
    return; // room-state follows
  } else if (msg.type === "kicked") {
    localStorage.removeItem(SESSION_KEY);
    state = null;
    notice = msg.reason;
    closeIntentionally();
  } else if (msg.type === "error") {
    notice = msg.message;
    if (state) toast(`⚠️ ${msg.message}`);
    else localStorage.removeItem(SESSION_KEY);
  }
  updateKickBanner();
  render();
}

function reconnect() {
  const saved = localStorage.getItem(SESSION_KEY);
  if (!saved) return render();
  const { code, sessionToken } = JSON.parse(saved);
  connect(() => send({ type: "reconnect", code, sessionToken }));
}

// ---- In-progress stroke persistence (survives refresh/reconnect) ----
function restoreStrokes() {
  if (!state || state.phase !== "drawing") return;
  drawingKey = `lss-drawing-${state.code}-${state.round}`;
  try { strokes = JSON.parse(localStorage.getItem(drawingKey) ?? "[]") as Stroke[]; }
  catch { strokes = []; }
}
function saveStrokes() {
  if (drawingKey) localStorage.setItem(drawingKey, JSON.stringify(strokes));
}
function clearSavedStrokes() {
  if (drawingKey) localStorage.removeItem(drawingKey);
  strokes = [];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function render() {
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  if (!state) return renderHome();
  if (state.phase === "drawing") return renderDrawing();
  if (state.phase === "voting" || state.phase === "revote") return renderVoting();
  if (state.phase === "reveal") return renderReveal();
  if (state.phase === "results") { galleryIndex = 0; return renderResults(); }
  return renderLobby();
}

function renderHome() {
  app.innerHTML = `
    <h1>🎨 Last Sketch Standing</h1>
    <p class="sub">Draw the prompt. Vote out the weakest sketch. Be the last one standing.</p>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ""}
    <label>Your nickname
      <input id="nickname" maxlength="16" autocomplete="off" placeholder="e.g. Muhammad" />
    </label>
    <button id="create" class="primary">Create private room</button>
    <div class="divider">or join a room</div>
    <label>Room code
      <input id="code" maxlength="5" autocomplete="off" placeholder="ABCDE" style="text-transform:uppercase" />
    </label>
    <button id="join">Join room</button>`;
  const nickname = () => (document.getElementById("nickname") as HTMLInputElement).value.trim();
  document.getElementById("create")!.onclick = () =>
    connect(() => send({ type: "create-room", nickname: nickname() }));
  document.getElementById("join")!.onclick = () => {
    const code = (document.getElementById("code") as HTMLInputElement).value.trim().toUpperCase();
    connect(() => send({ type: "join-room", nickname: nickname(), code }));
  };
}

function renderLobby() {
  const s = state!;
  const me = s.players.find((p) => p.id === myId);
  const isHost = me?.isHost ?? false;
  app.innerHTML = `
    <h1>Lobby</h1>
    <p class="sub">Share this code with your friends:</p>
    <div class="code">${esc(s.code)}</div>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ""}
    <h2>Players (${s.players.length}/${s.maxPlayers})</h2>
    <ul class="players">
      ${s.players.map((p) => `
        <li class="${p.connected ? "" : "away"}">
          <span>${esc(p.nickname)}${p.id === myId ? " (you)" : ""}${p.isHost ? " 👑 host" : ""}${p.connected ? "" : " — away"}</span>
          ${isHost && p.id !== myId ? `<button class="kick" data-kick="${p.id}">Kick</button>` : ""}
        </li>`).join("")}
    </ul>
    ${isHost ? `
      <label>Minimum players to start
        <select id="minPlayers">
          <option value="4" ${s.minPlayers === 4 ? "selected" : ""}>4 — testing</option>
          <option value="6" ${s.minPlayers === 6 ? "selected" : ""}>6 — normal game</option>
        </select>
      </label>
      <button id="start" class="primary" ${s.canStart ? "" : "disabled"}>
        ${s.canStart ? "Start game" : `Waiting for players (${s.players.length}/${s.minPlayers})`}
      </button>`
    : `<p class="sub">Waiting for the host to start… (needs ${s.minPlayers} players)</p>`}
    <button id="leave" class="ghost">Leave room</button>`;
  app.querySelectorAll<HTMLButtonElement>("[data-kick]").forEach((b) => {
    b.onclick = () => send({ type: "kick", playerId: b.dataset.kick! });
  });
  const sel = document.getElementById("minPlayers") as HTMLSelectElement | null;
  if (sel) sel.onchange = () =>
    send({ type: "set-min-players", minPlayers: Number(sel.value) as MinPlayers });
  const start = document.getElementById("start");
  if (start) start.onclick = () => send({ type: "start-game" });
  document.getElementById("leave")!.onclick = () => {
    send({ type: "leave-room" });
    localStorage.removeItem(SESSION_KEY);
    state = null; notice = ""; closeIntentionally(); render();
  };
}

const me = () => state?.players.find((p) => p.id === myId);
const playerListHtml = () => `
  <ul class="players">
    ${state!.players.map((p) => `
      <li class="${p.connected ? "" : "away"} ${p.alive ? "" : "eliminated"}">
        <span>${esc(p.nickname)}${p.id === myId ? " (you)" : ""}${p.isHost ? " 👑" : ""}${p.alive ? "" : " — eliminated 👻"}${p.connected ? "" : " — away"}</span>
      </li>`).join("")}
  </ul>`;

// ---- Drawing screen ----
function renderDrawing() {
  const s = state!;
  if (me() && !me()!.alive) {
    // Eliminated: spectate this round, vote when voting opens.
    app.innerHTML = `
      <div class="drawHead">
        <div>
          <div class="promptLabel">${s.isFinal ? "🏆 Final round" : `Round ${s.round}`} — they're drawing:</div>
          <div class="prompt">${esc(s.prompt ?? "")}</div>
        </div>
        <div id="countdown" class="countdown">--</div>
      </div>
      <p class="sub">👻 You're eliminated, so you don't draw — but your vote for the <strong>${s.isFinal ? "BEST" : "weakest"}</strong> still counts when voting opens.</p>
      <p id="submittedInfo" class="sub"></p>
      <h2>Players</h2>
      ${playerListHtml()}
      ${kickButtonHtml()}`;
    bindKickButton();
    updateDrawingHud();
    countdownTimer = setInterval(updateCountdown, 250);
    updateCountdown();
    return;
  }
  app.innerHTML = `
    <div class="drawHead">
      <div>
        <div class="promptLabel">${s.isFinal ? "🏆 Final round — draw this:" : "Draw this:"}</div>
        <div class="prompt">${esc(s.prompt ?? "")}</div>
      </div>
      <div id="countdown" class="countdown">--</div>
    </div>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ""}
    <canvas id="drawCanvas"></canvas>
    <div id="tools" ${youSubmitted ? "hidden" : ""}>
      <div class="toolRow" id="colours">
        ${COLOURS.map((c) => `<button class="swatch ${c === colour && tool === "brush" ? "active" : ""}" data-colour="${c}" style="background:${c}" aria-label="colour ${c}"></button>`).join("")}
      </div>
      <div class="toolRow">
        <button id="brushBtn" class="tool ${tool === "brush" ? "active" : ""}">✏️ Brush</button>
        <button id="eraserBtn" class="tool ${tool === "eraser" ? "active" : ""}">🧽 Eraser</button>
        ${SIZES.map(([label, size]) =>
          `<button class="tool sizeBtn ${size === brushSize ? "active" : ""}" data-size="${size}">${label}</button>`).join("")}
      </div>
      <div class="toolRow">
        <button id="undoBtn" class="tool">↩ Undo</button>
        <button id="clearBtn" class="tool">🗑 Clear</button>
      </div>
      <button id="doneBtn" class="primary">Done — submit my drawing</button>
    </div>
    <p id="submittedInfo" class="sub"></p>
    <p id="awayInfo" class="sub"></p>
    ${kickButtonHtml()}`;

  bindKickButton();
  setupCanvas();
  updateDrawingHud();
  countdownTimer = setInterval(updateCountdown, 250);
  updateCountdown();

  app.querySelectorAll<HTMLButtonElement>("[data-colour]").forEach((b) => {
    b.onclick = () => { colour = b.dataset.colour!; tool = "brush"; renderDrawing(); };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-size]").forEach((b) => {
    b.onclick = () => { brushSize = Number(b.dataset.size); renderDrawing(); };
  });
  document.getElementById("brushBtn")!.onclick = () => { tool = "brush"; renderDrawing(); };
  document.getElementById("eraserBtn")!.onclick = () => { tool = "eraser"; renderDrawing(); };
  document.getElementById("undoBtn")!.onclick = () => { strokes.pop(); saveStrokes(); redraw(); };
  document.getElementById("clearBtn")!.onclick = () => { strokes = []; saveStrokes(); redraw(); };
  document.getElementById("doneBtn")!.onclick = () => {
    send({ type: "submit-drawing", strokes });
    youSubmitted = true;
    renderDrawing();
  };
}

function updateCountdown() {
  const el = document.getElementById("countdown");
  if (!el || !state?.deadlineEpochMs) return;
  const remaining = Math.max(0, state.deadlineEpochMs - (Date.now() + clockOffsetMs));
  const secs = Math.ceil(remaining / 1000);
  el.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  el.classList.toggle("urgent", secs <= 10);
}

function updateDrawingHud() {
  const info = document.getElementById("submittedInfo");
  if (info && state) {
    info.textContent = youSubmitted
      ? `✅ Submitted! Waiting for others… (${state.submittedCount}/${state.drawingTotal} submitted)`
      : `${state.submittedCount}/${state.drawingTotal} players have submitted`;
  }
  const tools = document.getElementById("tools");
  if (tools && youSubmitted) tools.hidden = true;
  const away = document.getElementById("awayInfo");
  if (away) away.textContent = awaySummary();
}

function setupCanvas() {
  const canvas = document.getElementById("drawCanvas") as HTMLCanvasElement;
  const fit = () => {
    const w = canvas.clientWidth;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(w * dpr); // square canvas
    redraw();
  };
  fit();
  window.addEventListener("resize", fit);

  // No image uploads / pasting / drag-drop — brush strokes only.
  for (const ev of ["paste", "drop", "dragover"] as const)
    canvas.addEventListener(ev, (e) => e.preventDefault());
  document.addEventListener("paste", (e) => { if (state?.phase === "drawing") e.preventDefault(); });

  const pos = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (youSubmitted) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    currentStroke = { tool, color: colour, size: brushSize, points: [pos(e)] };
    strokes.push(currentStroke);
    redraw();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!currentStroke || youSubmitted) return;
    e.preventDefault();
    currentStroke.points.push(pos(e));
    redraw();
  });
  const end = () => { if (currentStroke) { currentStroke = null; saveStrokes(); } };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
}

function redraw() {
  const canvas = document.getElementById("drawCanvas") as HTMLCanvasElement | null;
  if (canvas) paintStrokes(canvas, strokes);
}

// Paint a stroke list onto any square canvas (drawing screen + thumbnails).
function paintStrokes(canvas: HTMLCanvasElement, list: Stroke[]) {
  const ctx = canvas.getContext("2d")!;
  const w = canvas.width;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, w);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const st of list) {
    ctx.strokeStyle = st.tool === "eraser" ? "#ffffff" : st.color;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = Math.max(1, st.size * w);
    if (st.points.length === 1) {
      ctx.beginPath();
      ctx.arc(st.points[0].x * w, st.points[0].y * w, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(st.points[0].x * w, st.points[0].y * w);
    for (const p of st.points.slice(1)) ctx.lineTo(p.x * w, p.y * w);
    ctx.stroke();
  }
}

// ---- Voting screen (anonymous drawings, vote for the weakest) ----
function renderVoting() {
  const s = state!;
  const iAmOut = me() ? !me()!.alive : false;
  app.innerHTML = `
    <div class="drawHead">
      <div>
        <div class="promptLabel">${isFinalVote ? "🏆 Final — vote for the BEST" : isRevote ? "⚖️ Tie! Revote" : `Round ${s.round} — voting`}${isFinalVote && isRevote ? " ⚖️ tie revote" : ""}</div>
        <div class="prompt">${esc(s.prompt ?? "")}</div>
      </div>
      <div id="countdown" class="countdown">--</div>
    </div>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ""}
    <p class="sub">${isRevote
      ? `These drawings tied. Vote again for the <strong>${isFinalVote ? "BEST" : "weakest"}</strong> — still tied means a random pick. 🎲`
      : isFinalVote
        ? "Tap the <strong>BEST</strong> drawing — the winner takes the crown. Nobody knows whose is whose. 🤫"
        : "Tap the <strong>weakest</strong> drawing. Nobody knows whose is whose. 🤫"}
      ${iAmOut ? "<br>👻 You're out, but your vote still counts." : ""}
      <br>${myVote ? "✅ Vote cast — tap another drawing to change it." : "You haven't voted yet."}
      <br>${s.votedCount}/${s.votingTotal} players have voted</p>
    <div class="voteGrid">
      ${votingDrawings.map((d, i) => {
        const mine = d.drawingId === myDrawingId;
        const selected = d.drawingId === myVote;
        return `
        <button class="voteCard ${selected ? (isFinalVote ? "selectedBest" : "selected") : ""} ${mine ? "mine" : ""}"
          data-vote="${d.drawingId}" ${mine ? "disabled" : ""}>
          <canvas class="thumb" data-thumb="${i}"></canvas>
          <span class="voteLabel">${mine ? "⭐ Yours" : `Drawing ${i + 1}`}${selected ? (isFinalVote ? " — your vote 🏆" : " — your vote ❌") : ""}</span>
        </button>`;
      }).join("")}
    </div>
    ${kickButtonHtml()}
    <h2>Players</h2>
    ${playerListHtml()}`;
  bindKickButton();
  paintThumbs(votingDrawings.map((d) => d.strokes));
  app.querySelectorAll<HTMLButtonElement>("[data-vote]").forEach((b) => {
    b.onclick = () => { notice = ""; send({ type: "vote", drawingId: b.dataset.vote! }); };
  });
  countdownTimer = setInterval(updateCountdown, 250);
  updateCountdown();
}

function paintThumbs(lists: Stroke[][]) {
  app.querySelectorAll<HTMLCanvasElement>("[data-thumb]").forEach((canvas) => {
    const w = canvas.clientWidth || 200;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(w * dpr);
    paintStrokes(canvas, lists[Number(canvas.dataset.thumb)] ?? []);
  });
}

// ---- Reveal screen (eliminated player named, others stay anonymous) ----
function renderReveal() {
  const s = state!;
  const r = revealData;
  if (!r) {
    app.innerHTML = `<h1>🗳️ Counting votes…</h1>`;
    return;
  }
  const iAmOut = r.eliminatedNickname === me()?.nickname;
  const isHost = me()?.isHost ?? false;
  const nextLabel = r.aliveCount <= 3 ? "To the final 🏆" : "Next round ▶";
  app.innerHTML = `
    <div class="drawHead">
      <div>
        <div class="promptLabel">Round ${r.round} — eliminated</div>
        <div class="prompt">${esc(r.eliminatedNickname)} is out! 💀</div>
      </div>
      <div id="countdown" class="countdown">--</div>
    </div>
    <p class="sub">Prompt was: <strong>${esc(r.prompt)}</strong>
      ${r.randomTiebreak ? "<br>🎲 Still tied after the revote — picked at random." : ""}
      ${iAmOut ? "<br>👻 That's you — you stay and vote in every round from now on." : ""}</p>
    <canvas id="revealCanvas" class="revealCanvas"></canvas>
    <h2>Votes</h2>
    <div class="voteGrid">
      ${r.results.map((res, i) => `
        <div class="voteCard static ${res.eliminated ? "eliminatedCard" : ""}">
          <canvas class="thumb" data-thumb="${i}"></canvas>
          <span class="voteLabel">${res.eliminated ? `💀 ${esc(r.eliminatedNickname)}` : "Anonymous"}
            — ${res.votes} vote${res.votes === 1 ? "" : "s"}</span>
        </div>`).join("")}
    </div>
    <h2>Still standing (${s.aliveCount})</h2>
    ${playerListHtml()}
    ${isHost
      ? `<button id="nextBtn" class="primary">${nextLabel}</button>`
      : `<p class="sub">Next round starts automatically…</p>`}
    ${kickButtonHtml()}`;
  const big = document.getElementById("revealCanvas") as HTMLCanvasElement;
  const w = big.clientWidth || 320;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  big.width = Math.round(w * dpr);
  big.height = Math.round(w * dpr);
  paintStrokes(big, r.eliminatedDrawing.strokes);
  paintThumbs(r.results.map((res) => res.strokes));
  bindKickButton();
  const next = document.getElementById("nextBtn");
  if (next) next.onclick = () => send({ type: "next-round" });
  countdownTimer = setInterval(updateCountdown, 250);
  updateCountdown();
}

// ---- Results screen (winner + full gallery, authors revealed) ----
function renderResults() {
  const s = state!;
  const r = resultsData;
  if (!r) { app.innerHTML = `<h1>🏆 Counting the final votes…</h1>`; return; }
  const isHost = me()?.isHost ?? false;
  const iWon = r.winnerNickname === me()?.nickname;
  app.innerHTML = `
    <h1>🏆 ${esc(r.winnerNickname)} wins!</h1>
    <p class="sub">${iWon ? "🎉 That's you — last sketch standing!" : "Last sketch standing takes the crown."}
      ${r.winReason ? `<br>${esc(r.winReason)}` : ""}
      ${r.randomTiebreak ? "<br>🎲 Still tied after the revote — winner picked at random." : ""}</p>
    <canvas id="winnerCanvas" class="winnerCanvas"></canvas>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ""}
    ${isHost
      ? `<button id="againBtn" class="primary">▶ Play again (same room)</button>`
      : `<p class="sub">Waiting for the host to play again…</p>`}
    <button id="leaveBtn" class="ghost">Leave room</button>
    ${kickButtonHtml()}
    <h2>🖼️ Every drawing</h2>
    ${r.rounds.map((round) => `
      <h3 class="galleryHead">${round.isFinal ? "🏆 Final round" : `Round ${round.round}`} — ${esc(round.prompt)}</h3>
      <div class="voteGrid">
        ${round.drawings.map((d) => `
          <div class="voteCard static ${d.winner ? "winnerCard" : ""} ${d.eliminated ? "eliminatedCard" : ""}">
            <canvas class="thumb" data-thumb="${galleryIndex++}"></canvas>
            <span class="voteLabel">${esc(d.authorNickname)}
              ${d.winner ? "🏆 winner" : d.eliminated ? "💀 eliminated" : ""}
              <br>${d.votes} vote${d.votes === 1 ? "" : "s"}</span>
          </div>`).join("")}
      </div>`).join("")}
    <h2>Players</h2>
    ${playerListHtml()}`;
  const big = document.getElementById("winnerCanvas") as HTMLCanvasElement;
  const w = big.clientWidth || 320;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  big.width = Math.round(w * dpr);
  big.height = Math.round(w * dpr);
  paintStrokes(big, r.winningDrawing.strokes);
  paintThumbs(r.rounds.flatMap((round) => round.drawings.map((d) => d.strokes)));
  bindKickButton();
  const again = document.getElementById("againBtn");
  if (again) again.onclick = () => send({ type: "play-again" });
  document.getElementById("leaveBtn")!.onclick = () => {
    send({ type: "leave-room" });
    localStorage.removeItem(SESSION_KEY);
    state = null; resultsData = null; notice = ""; closeIntentionally(); render();
  };
}

// Try to restore a previous seat (private session token), else show home.
if (localStorage.getItem(SESSION_KEY)) reconnect(); else render();
