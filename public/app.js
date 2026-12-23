import {
  GRID_SIZE,
  create2048State,
  createMemoryDeck,
  createSnakeState,
  getTicTacToeWinner,
  isValid2048State,
  isValidMemoryState,
  isValidRockPaperScissorsState,
  isValidSnakeState,
  isValidTicTacToeState,
  move2048,
  stepSnake,
  turnSnake
} from "./game-logic.js";
import { clearProgress, loadProgress, saveProgress } from "./progress.js";

const gameDialog = document.querySelector("#game-dialog");
const gameContent = document.querySelector("#game-content");
const dialogTitle = document.querySelector("#dialog-title");
const dialogSubtitle = document.querySelector("#dialog-subtitle");
const saveStatus = document.querySelector("#save-status");
const siteStatus = document.querySelector("#progress-notice");
const continueSection = document.querySelector("#continue");
const continueGrid = document.querySelector("#continue-grid");
const progressCache = new Map();
const SAVE_DELAY_MS = 450;
let activeGame = null;
let activeSession = null;
let saveTimer = null;
let storageUnavailable = false;

function setProgressMessage(message, isError = false) {
  siteStatus.textContent = message;
  siteStatus.dataset.error = String(isError);
  if (saveStatus) {
    saveStatus.textContent = message;
    saveStatus.dataset.error = String(isError);
    saveStatus.dataset.saved = String(!isError);
  }
}

function setSaveMessage(message, { saved = false, error = false } = {}) {
  saveStatus.textContent = message;
  saveStatus.dataset.saved = String(saved);
  saveStatus.dataset.error = String(error);
}

const GAME_INFO = {
  snake: { title: "Neon Snake", icon: "S", summary: (state) => `${state.score} points saved` },
  memory: { title: "Memory Match", icon: "M", summary: (state) => `${state.matched.length / 2} pairs · ${state.moves} moves` },
  "2048": { title: "2048", icon: "2048", summary: (state) => `Score ${state.score}` },
  tic: { title: "Tic-Tac-Toe", icon: "XO", summary: (state) => `${state.board.filter(Boolean).length} turns saved` },
  rps: { title: "Rock Paper Scissors", icon: "R", summary: (state) => `${state.wins} wins · ${state.rounds} rounds` }
};

function getSavedProgress(gameId) {
  if (progressCache.has(gameId)) return progressCache.get(gameId);
  if (storageUnavailable) return null;

  try {
    const result = loadProgress(window.localStorage, gameId, games[gameId].validate);
    progressCache.set(gameId, result.state);
    if (result.corrupt) {
      setProgressMessage(`An unreadable ${GAME_INFO[gameId].title} save was removed.`, true);
    }
    return result.state;
  } catch {
    storageUnavailable = true;
    setProgressMessage("This browser could not access local saves. Games will still play.", true);
    progressCache.set(gameId, null);
    return null;
  }
}

function updateGameCard(gameId, state) {
  document.querySelectorAll(".game-card").forEach((card) => {
    if (card.dataset.game !== gameId) return;
    const hasSave = Boolean(state);
    card.querySelector("[data-saved-badge]").hidden = !hasSave;
    card.querySelector("[data-action-label]").textContent = hasSave ? "Continue" : "Play";
  });
  if (gameId === "snake") {
    document.querySelector("#featured-action-label").textContent = state
      ? "Continue Snake"
      : "Play Snake";
  }
}

function createContinueCard(gameId, state) {
  const button = document.createElement("button");
  button.className = "continue-card";
  button.type = "button";
  button.dataset.resumeGame = gameId;

  const icon = document.createElement("span");
  icon.className = "continue-icon";
  icon.textContent = GAME_INFO[gameId].icon;
  const copy = document.createElement("span");
  copy.className = "continue-copy";
  const title = document.createElement("strong");
  title.textContent = GAME_INFO[gameId].title;
  const summary = document.createElement("small");
  summary.dataset.continueSummary = "";
  summary.textContent = GAME_INFO[gameId].summary(state);
  const arrow = document.createElement("span");
  arrow.className = "continue-arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "→";

  copy.append(title, summary);
  button.append(icon, copy, arrow);
  return button;
}

function updateContinueCard(gameId, state) {
  const existing = continueGrid.querySelector(`[data-resume-game="${gameId}"]`);
  if (!state) {
    existing?.remove();
  } else if (existing) {
    existing.querySelector("[data-continue-summary]").textContent = GAME_INFO[gameId].summary(state);
  } else {
    continueGrid.append(createContinueCard(gameId, state));
  }
  continueSection.hidden = continueGrid.children.length === 0;
}

function persistProgress(gameId, state, announce = false) {
  if (storageUnavailable) {
    if (announce) setSaveMessage("Local storage is unavailable; progress could not be saved.", { error: true });
    return false;
  }
  try {
    saveProgress(window.localStorage, gameId, state);
    progressCache.set(gameId, state);
    updateGameCard(gameId, state);
    updateContinueCard(gameId, state);
    if (announce) {
      setProgressMessage(`${GAME_INFO[gameId].title} progress saved on this device.`);
    }
    return true;
  } catch {
    setProgressMessage("Could not save progress. Check this browser's storage settings.", true);
    return false;
  }
}

function removeSavedProgress(gameId) {
  try {
    clearProgress(window.localStorage, gameId);
    progressCache.set(gameId, null);
    updateGameCard(gameId, null);
    updateContinueCard(gameId, null);
    return true;
  } catch {
    setProgressMessage("Could not clear the saved game. Check this browser's storage settings.", true);
    return false;
  }
}

function scheduleSave(gameId, snapshot) {
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    persistProgress(gameId, snapshot());
  }, SAVE_DELAY_MS);
}

function saveCurrentProgress() {
  if (!activeGame || !activeSession) return;
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = null;
  persistProgress(activeGame, activeSession.getState(), true);
}

function stopCurrentGame(save = true) {
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = null;
  if (save && activeGame && activeSession) {
    persistProgress(activeGame, activeSession.getState());
  }
  activeSession?.dispose();
  activeSession = null;
}

function mountSnake(container, saved, onChange) {
  container.innerHTML = `
    <div class="game-layout snake-layout">
      <div class="game-status-row"><span id="snake-status" role="status" aria-live="polite">Use the arrow keys or swipe.</span><span class="score-pill">Score <strong id="snake-score">0</strong></span></div>
      <canvas class="snake-board" id="snake-board" width="400" height="400" aria-label="Snake game board. Swipe or use the direction buttons."></canvas>
      <div class="snake-controls" aria-label="Touch controls">
        <button type="button" data-direction="up" aria-label="Move up">↑</button>
        <div><button type="button" data-direction="left" aria-label="Move left">←</button><button type="button" data-direction="down" aria-label="Move down">↓</button><button type="button" data-direction="right" aria-label="Move right">→</button></div>
      </div>
      <p class="game-help">Swipe the board or use the controls. Collect golden dots and avoid your tail.</p>
    </div>`;

  const canvas = container.querySelector("#snake-board");
  const context = canvas.getContext("2d");
  const status = container.querySelector("#snake-status");
  const score = container.querySelector("#snake-score");
  const cellSize = canvas.width / GRID_SIZE;
  let state = saved ? { ...saved, body: saved.body.map((segment) => ({ ...segment })) } : createSnakeState();
  let timer;
  let pointerStart = null;

  function snapshot() {
    return { ...state, body: state.body.map((segment) => ({ ...segment })), food: state.food && { ...state.food } };
  }

  function draw() {
    context.fillStyle = "#10192a";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "rgba(181, 200, 224, .07)";
    context.lineWidth = 1;
    for (let index = 1; index < GRID_SIZE; index += 1) {
      const line = index * cellSize;
      context.beginPath();
      context.moveTo(line, 0);
      context.lineTo(line, canvas.height);
      context.moveTo(0, line);
      context.lineTo(canvas.width, line);
      context.stroke();
    }

    if (state.food) {
      context.fillStyle = "#ffc36d";
      context.beginPath();
      context.arc((state.food.x + .5) * cellSize, (state.food.y + .5) * cellSize, cellSize * .29, 0, Math.PI * 2);
      context.fill();
    }
    state.body.forEach((segment, index) => {
      context.fillStyle = index === 0 ? "#9df2bd" : "#62d69a";
      context.beginPath();
      context.roundRect(segment.x * cellSize + 2, segment.y * cellSize + 2, cellSize - 4, cellSize - 4, 5);
      context.fill();
    });
    score.textContent = String(state.score);
  }

  function changeDirection(direction) {
    const nextState = turnSnake(state, direction);
    if (nextState !== state) {
      state = nextState;
      onChange(snapshot);
    }
  }

  const keyDirections = {
    ArrowUp: "up", w: "up", W: "up",
    ArrowRight: "right", d: "right", D: "right",
    ArrowDown: "down", s: "down", S: "down",
    ArrowLeft: "left", a: "left", A: "left"
  };
  function onKeydown(event) {
    const direction = keyDirections[event.key];
    if (direction && gameDialog.open && activeGame === "snake") {
      event.preventDefault();
      changeDirection(direction);
    }
  }
  function onPointerDown(event) {
    if (event.pointerType === "mouse") return;
    pointerStart = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  }
  function onPointerUp(event) {
    if (!pointerStart) return;
    const dx = event.clientX - pointerStart.x;
    const dy = event.clientY - pointerStart.y;
    pointerStart = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
    changeDirection(Math.abs(dx) > Math.abs(dy)
      ? (dx > 0 ? "right" : "left")
      : (dy > 0 ? "down" : "up"));
  }
  function onPointerCancel() {
    pointerStart = null;
  }

  window.addEventListener("keydown", onKeydown);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  container.querySelectorAll("[data-direction]").forEach((button) => {
    button.addEventListener("click", () => changeDirection(button.dataset.direction));
  });

  function updateStatus(resumed = false) {
    if (state.over) {
      status.textContent = state.food ? `Game over. Final score: ${state.score}.` : `You filled the board! Score: ${state.score}.`;
    } else {
      status.textContent = resumed ? "Saved run resumed. Use arrows, WASD, swipe, or touch controls." : "Use arrows, WASD, swipe, or touch controls.";
    }
  }
  function tick() {
    if (document.hidden || state.over) return;
    state = stepSnake(state);
    draw();
    updateStatus();
    onChange(snapshot);
    if (state.over) window.clearInterval(timer);
  }

  draw();
  updateStatus(Boolean(saved));
  if (!state.over) timer = window.setInterval(tick, 125);
  return {
    getState: snapshot,
    dispose() {
      window.clearInterval(timer);
      window.removeEventListener("keydown", onKeydown);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
    }
  };
}

function mountMemory(container, saved, onChange) {
  container.innerHTML = `
    <div class="game-layout">
      <div class="game-status-row"><span id="memory-status" role="status" aria-live="polite">Find all eight matching pairs.</span><span class="score-pill">Moves <strong id="memory-moves">0</strong></span></div>
      <div class="memory-board" id="memory-board" aria-label="Memory card grid"></div>
      <p class="game-help">Flip two cards at a time and remember where each symbol lives.</p>
    </div>`;

  const boardElement = container.querySelector("#memory-board");
  const status = container.querySelector("#memory-status");
  const movesElement = container.querySelector("#memory-moves");
  const state = saved
    ? {
        deck: saved.deck,
        matched: new Set(saved.matched),
        openCards: saved.openCards.length === 2 ? [] : [...saved.openCards],
        moves: saved.moves
      }
    : { deck: createMemoryDeck(), matched: new Set(), openCards: [], moves: 0 };
  let locked = false;
  let flipTimer;

  function snapshot() {
    return { deck: state.deck, matched: [...state.matched], openCards: [...state.openCards], moves: state.moves };
  }
  function updateStatus(resumed = false) {
    if (state.matched.size === state.deck.length) {
      status.textContent = `You found every pair in ${state.moves} moves!`;
    } else {
      status.textContent = `${state.matched.size / 2} of 8 pairs found.${resumed ? " Saved game resumed." : " Find all pairs."}`;
    }
  }
  function render() {
    boardElement.replaceChildren(...state.deck.map((card, index) => {
      const isOpen = state.openCards.includes(index);
      const isMatched = state.matched.has(index);
      const button = document.createElement("button");
      button.className = `memory-card${isOpen ? " is-open" : ""}${isMatched ? " is-matched" : ""}`;
      button.type = "button";
      button.dataset.cardIndex = String(index);
      button.textContent = isOpen || isMatched ? card.symbol : "?";
      button.setAttribute("aria-pressed", String(isOpen || isMatched));
      button.setAttribute("aria-label", isOpen || isMatched
        ? `Card ${index + 1}: ${card.symbol}${isMatched ? ", matched" : ""}`
        : `Card ${index + 1}, hidden`);
      button.disabled = isMatched;
      return button;
    }));
    movesElement.textContent = String(state.moves);
  }
  function onCardClick(event) {
    const button = event.target.closest("[data-card-index]");
    if (!button || locked) return;
    const index = Number(button.dataset.cardIndex);
    if (state.openCards.includes(index) || state.matched.has(index)) return;

    state.openCards.push(index);
    if (state.openCards.length === 2) {
      state.moves += 1;
      const [first, second] = state.openCards;
      if (state.deck[first].symbol === state.deck[second].symbol) {
        state.matched.add(first);
        state.matched.add(second);
        state.openCards = [];
      } else {
        locked = true;
        flipTimer = window.setTimeout(() => {
          state.openCards = [];
          locked = false;
          updateStatus();
          render();
          onChange(snapshot);
        }, 700);
      }
    }
    updateStatus();
    render();
    onChange(snapshot);
  }

  boardElement.addEventListener("click", onCardClick);
  updateStatus(Boolean(saved));
  render();
  return {
    getState: snapshot,
    dispose() {
      window.clearTimeout(flipTimer);
      boardElement.removeEventListener("click", onCardClick);
    }
  };
}

function mountTicTacToe(container, saved, onChange) {
  container.innerHTML = `
    <div class="game-layout">
      <div class="game-status-row"><span id="tic-status" role="status" aria-live="polite">X goes first. Take turns on the same device.</span><span class="score-pill">Two players</span></div>
      <div class="tic-board" id="tic-board" role="group" aria-label="Tic-Tac-Toe board"></div>
      <p class="game-help">Tap a square to place your mark. Get three in a row to win.</p>
    </div>`;

  const boardElement = container.querySelector("#tic-board");
  const status = container.querySelector("#tic-status");
  const state = saved
    ? { board: [...saved.board], currentPlayer: saved.currentPlayer, finished: saved.finished }
    : { board: Array(9).fill(""), currentPlayer: "X", finished: false };

  function snapshot() {
    return { board: [...state.board], currentPlayer: state.currentPlayer, finished: state.finished };
  }
  function updateStatus(resumed = false) {
    const winner = getTicTacToeWinner(state.board);
    if (winner) status.textContent = `${winner} wins! Use Restart to play again.`;
    else if (state.finished) status.textContent = "It's a draw. Use Restart to play again.";
    else status.textContent = `${state.currentPlayer}'s turn.${resumed ? " Saved game resumed." : ""}`;
  }
  function render() {
    boardElement.replaceChildren(...state.board.map((mark, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `tic-cell${mark ? ` mark-${mark.toLowerCase()}` : ""}`;
      button.dataset.cellIndex = String(index);
      button.textContent = mark;
      button.disabled = Boolean(mark) || state.finished;
      button.setAttribute("aria-label", `Cell ${index + 1}${mark ? `, ${mark}` : ", empty"}`);
      return button;
    }));
  }
  function onCellClick(event) {
    const button = event.target.closest("[data-cell-index]");
    if (!button || state.finished) return;
    const index = Number(button.dataset.cellIndex);
    if (state.board[index]) return;
    state.board[index] = state.currentPlayer;
    const winner = getTicTacToeWinner(state.board);
    if (winner || state.board.every(Boolean)) {
      state.finished = true;
    } else {
      state.currentPlayer = state.currentPlayer === "X" ? "O" : "X";
    }
    updateStatus();
    render();
    onChange(snapshot);
  }

  boardElement.addEventListener("click", onCellClick);
  updateStatus(Boolean(saved));
  render();
  return {
    getState: snapshot,
    dispose: () => boardElement.removeEventListener("click", onCellClick)
  };
}

function mountRockPaperScissors(container, saved, onChange) {
  container.innerHTML = `
    <div class="game-layout rps-layout">
      <div class="game-status-row"><span id="rps-status" role="status" aria-live="polite">Choose your move.</span><span class="score-pill">Rounds <strong id="rps-rounds">0</strong></span></div>
      <div class="rps-stats"><span>Wins <strong id="rps-wins">0</strong></span><span>Losses <strong id="rps-losses">0</strong></span><span>Ties <strong id="rps-ties">0</strong></span></div>
      <div class="rps-score" id="rps-result" aria-live="polite"><span>YOU</span><strong>VS</strong><span>ARCADE</span></div>
      <div class="rps-choices">
        <button type="button" data-choice="rock"><span aria-hidden="true">✊</span><strong>Rock</strong></button>
        <button type="button" data-choice="paper"><span aria-hidden="true">✋</span><strong>Paper</strong></button>
        <button type="button" data-choice="scissors"><span aria-hidden="true">✌</span><strong>Scissors</strong></button>
      </div>
      <p class="game-help">Tap a move to play. Results save on this device.</p>
    </div>`;

  const status = container.querySelector("#rps-status");
  const result = container.querySelector("#rps-result");
  const roundsElement = container.querySelector("#rps-rounds");
  const winsElement = container.querySelector("#rps-wins");
  const lossesElement = container.querySelector("#rps-losses");
  const tiesElement = container.querySelector("#rps-ties");
  const choices = ["rock", "paper", "scissors"];
  const symbols = { rock: "✊", paper: "✋", scissors: "✌" };
  const state = saved
    ? { ...saved }
    : { rounds: 0, wins: 0, losses: 0, ties: 0, lastPlayer: null, lastArcade: null };

  function snapshot() {
    return { ...state };
  }
  function render(resumed = false) {
    roundsElement.textContent = String(state.rounds);
    winsElement.textContent = String(state.wins);
    lossesElement.textContent = String(state.losses);
    tiesElement.textContent = String(state.ties);
    if (state.lastPlayer) {
      const tie = state.lastPlayer === state.lastArcade;
      const won = !tie && (
        (state.lastPlayer === "rock" && state.lastArcade === "scissors")
        || (state.lastPlayer === "paper" && state.lastArcade === "rock")
        || (state.lastPlayer === "scissors" && state.lastArcade === "paper")
      );
      result.replaceChildren();
      for (const [choice, label] of [[state.lastPlayer, "YOU"], [state.lastArcade, "ARCADE"]]) {
        const side = document.createElement("span");
        side.textContent = symbols[choice];
        const small = document.createElement("small");
        small.textContent = label;
        side.append(small);
        result.append(side);
        if (label === "YOU") {
          const outcome = document.createElement("strong");
          outcome.textContent = tie ? "=" : won ? ">" : "<";
          result.append(outcome);
        }
      }
      result.setAttribute("aria-label", `You chose ${state.lastPlayer}; arcade chose ${state.lastArcade}. ${tie ? "It's a tie." : won ? "You win." : "Arcade wins."}`);
      status.textContent = `${tie ? "It's a tie!" : won ? "You win this round!" : "The arcade wins this round."}${resumed ? " Saved results restored." : ""}`;
    } else {
      status.textContent = resumed ? "Saved results restored. Choose your move." : "Choose your move.";
    }
  }
  function onChoice(event) {
    const button = event.target.closest("[data-choice]");
    if (!button) return;
    state.lastPlayer = button.dataset.choice;
    state.lastArcade = choices[Math.floor(Math.random() * choices.length)];
    const tie = state.lastPlayer === state.lastArcade;
    const won = !tie && (
      (state.lastPlayer === "rock" && state.lastArcade === "scissors")
      || (state.lastPlayer === "paper" && state.lastArcade === "rock")
      || (state.lastPlayer === "scissors" && state.lastArcade === "paper")
    );
    state.rounds += 1;
    if (tie) state.ties += 1;
    else if (won) state.wins += 1;
    else state.losses += 1;
    render();
    onChange(snapshot);
  }

  const choiceButtons = container.querySelector(".rps-choices");
  choiceButtons.addEventListener("click", onChoice);
  render(Boolean(saved));
  return {
    getState: snapshot,
    dispose: () => choiceButtons.removeEventListener("click", onChoice)
  };
}

function mount2048(container, saved, onChange) {
  container.innerHTML = `
    <div class="game-layout tile-layout">
      <div class="game-status-row"><span id="tile-status" role="status" aria-live="polite">Swipe, use arrows, or tap a direction.</span><span class="tile-score"><span class="score-pill">Score <strong id="tile-score">0</strong></span></span></div>
      <div class="tile-board" id="tile-board" role="grid" aria-label="2048 game board"></div>
      <div class="tile-controls" aria-label="Touch controls">
        <button type="button" data-tile-direction="up" aria-label="Slide up">↑</button>
        <div><button type="button" data-tile-direction="left" aria-label="Slide left">←</button><button type="button" data-tile-direction="down" aria-label="Slide down">↓</button><button type="button" data-tile-direction="right" aria-label="Slide right">→</button></div>
      </div>
      <p class="game-help">Join matching tiles. Your board and score save as you play.</p>
    </div>`;

  const boardElement = container.querySelector("#tile-board");
  const status = container.querySelector("#tile-status");
  const scoreElement = container.querySelector("#tile-score");
  let state = saved ? { board: [...saved.board], score: saved.score, over: saved.over } : create2048State();
  let pointerStart = null;

  function snapshot() {
    return { board: [...state.board], score: state.score, over: state.over };
  }
  function updateStatus(resumed = false) {
    if (state.over) status.textContent = "No more moves. Restart to play again.";
    else if (state.board.some((value) => value >= 2048)) status.textContent = "2048 reached! Keep going for a higher score.";
    else status.textContent = resumed ? "Saved board resumed. Keep combining tiles." : "Swipe, use arrows, or tap a direction.";
  }
  function render() {
    boardElement.replaceChildren(...state.board.map((value, index) => {
      const cell = document.createElement("div");
      cell.className = "tile-cell";
      cell.setAttribute("role", "gridcell");
      cell.dataset.value = String(value);
      if (value >= 128) cell.dataset.large = "true";
      cell.textContent = value ? String(value) : "";
      cell.setAttribute("aria-label", value ? `Cell ${index + 1}: ${value}` : `Cell ${index + 1}: empty`);
      return cell;
    }));
    scoreElement.textContent = String(state.score);
  }
  function move(direction) {
    const nextState = move2048(state, direction);
    if (nextState === state) {
      if (state.over) updateStatus();
      return;
    }
    state = nextState;
    updateStatus();
    render();
    onChange(snapshot);
  }
  const keyDirections = {
    ArrowUp: "up", w: "up", W: "up",
    ArrowRight: "right", d: "right", D: "right",
    ArrowDown: "down", s: "down", S: "down",
    ArrowLeft: "left", a: "left", A: "left"
  };
  function onKeydown(event) {
    const direction = keyDirections[event.key];
    if (direction && gameDialog.open && activeGame === "2048") {
      event.preventDefault();
      move(direction);
    }
  }
  function onPointerDown(event) {
    if (event.pointerType === "mouse") return;
    pointerStart = { x: event.clientX, y: event.clientY };
    boardElement.setPointerCapture(event.pointerId);
  }
  function onPointerUp(event) {
    if (!pointerStart) return;
    const dx = event.clientX - pointerStart.x;
    const dy = event.clientY - pointerStart.y;
    pointerStart = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
    move(Math.abs(dx) > Math.abs(dy)
      ? (dx > 0 ? "right" : "left")
      : (dy > 0 ? "down" : "up"));
  }
  function cancelPointer() {
    pointerStart = null;
  }

  window.addEventListener("keydown", onKeydown);
  boardElement.addEventListener("pointerdown", onPointerDown);
  boardElement.addEventListener("pointerup", onPointerUp);
  boardElement.addEventListener("pointercancel", cancelPointer);
  container.querySelectorAll("[data-tile-direction]").forEach((button) => {
    button.addEventListener("click", () => move(button.dataset.tileDirection));
  });
  updateStatus(Boolean(saved));
  render();
  return {
    getState: snapshot,
    dispose() {
      window.removeEventListener("keydown", onKeydown);
      boardElement.removeEventListener("pointerdown", onPointerDown);
      boardElement.removeEventListener("pointerup", onPointerUp);
      boardElement.removeEventListener("pointercancel", cancelPointer);
    }
  };
}

const games = {
  snake: { title: GAME_INFO.snake.title, subtitle: "A classic chase with a neon twist.", validate: isValidSnakeState, mount: mountSnake },
  memory: { title: GAME_INFO.memory.title, subtitle: "Flip, focus, and find every pair.", validate: isValidMemoryState, mount: mountMemory },
  "2048": { title: GAME_INFO["2048"].title, subtitle: "Slide tiles together and build a bigger number.", validate: isValid2048State, mount: mount2048 },
  tic: { title: GAME_INFO.tic.title, subtitle: "A quick head-to-head for two players.", validate: isValidTicTacToeState, mount: mountTicTacToe },
  rps: { title: GAME_INFO.rps.title, subtitle: "Pick your move and challenge the arcade.", validate: isValidRockPaperScissorsState, mount: mountRockPaperScissors }
};

function launchGame(gameId) {
  if (!games[gameId]) return;
  if (activeSession) stopCurrentGame(true);
  const saved = getSavedProgress(gameId);
  activeGame = gameId;
  dialogTitle.textContent = games[gameId].title;
  dialogSubtitle.textContent = games[gameId].subtitle;
  gameContent.replaceChildren();
  setSaveMessage(saved ? "Saved progress loaded. Changes auto-save on this device." : "Changes auto-save on this device.");
  activeSession = games[gameId].mount(
    gameContent,
    saved,
    (snapshot) => scheduleSave(gameId, snapshot)
  );
  if (!gameDialog.open) gameDialog.showModal();
}

function refreshSavedGames() {
  for (const gameId of Object.keys(games)) {
    const state = getSavedProgress(gameId);
    updateGameCard(gameId, state);
    if (state) continueGrid.append(createContinueCard(gameId, state));
  }
  continueSection.hidden = continueGrid.children.length === 0;
}

document.querySelectorAll("[data-game]").forEach((button) => {
  button.addEventListener("click", () => launchGame(button.dataset.game));
});

continueGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-resume-game]");
  if (button) launchGame(button.dataset.resumeGame);
});

document.querySelectorAll("[data-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector("[data-filter].is-active")?.classList.remove("is-active");
    document.querySelectorAll("[data-filter]").forEach((filter) => {
      filter.setAttribute("aria-pressed", String(filter === button));
    });
    button.classList.add("is-active");
    const category = button.dataset.filter;
    const query = document.querySelector("#game-search").value.trim().toLowerCase();
    let visible = 0;
    document.querySelectorAll(".game-card").forEach((card) => {
      const matchesCategory = category === "all" || card.dataset.category === category;
      const matchesQuery = card.textContent.toLowerCase().includes(query);
      card.hidden = !matchesCategory || !matchesQuery;
      if (!card.hidden) visible += 1;
    });
    document.querySelector("#empty-state").hidden = visible > 0;
  });
});

document.querySelector("#game-search").addEventListener("input", () => {
  document.querySelector(".is-active[data-filter]").click();
});

document.querySelectorAll("[data-scroll]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector("#game-grid").scrollBy({
      left: Number(button.dataset.scroll) * 280,
      behavior: "smooth"
    });
  });
});

document.querySelector("#save-game").addEventListener("click", saveCurrentProgress);
document.querySelector("#game-close").addEventListener("click", () => gameDialog.close());
gameDialog.addEventListener("click", (event) => {
  if (event.target === gameDialog) gameDialog.close();
});
document.querySelector("#restart-game").addEventListener("click", () => {
  if (!activeGame) return;
  const gameId = activeGame;
  stopCurrentGame(false);
  removeSavedProgress(gameId);
  launchGame(gameId);
});
gameDialog.addEventListener("close", () => {
  stopCurrentGame(true);
  activeGame = null;
});

window.addEventListener("storage", (event) => {
  const prefix = "pixel-play-progress-v1:";
  if (!event.key?.startsWith(prefix)) return;
  const gameId = event.key.slice(prefix.length);
  if (!games[gameId]) return;
  progressCache.delete(gameId);
  const state = getSavedProgress(gameId);
  updateGameCard(gameId, state);
  updateContinueCard(gameId, state);
});

document.querySelector("#year").textContent = String(new Date().getFullYear());
refreshSavedGames();
