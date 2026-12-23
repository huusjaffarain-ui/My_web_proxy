export const GRID_SIZE = 20;
export const GRID_2048_SIZE = 4;
export const GRID_2048_CELLS = GRID_2048_SIZE * GRID_2048_SIZE;

const DIRECTIONS = {
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 }
};

const OPPOSITES = {
  up: "down",
  right: "left",
  down: "up",
  left: "right"
};

const MEMORY_SYMBOLS = ["◆", "●", "▲", "★", "☀", "♫", "✦", "⬟"];
const GAME_2048_DIRECTIONS = new Set(["up", "right", "down", "left"]);

function isCell(cell) {
  return cell && Number.isInteger(cell.x) && Number.isInteger(cell.y)
    && cell.x >= 0 && cell.y >= 0 && cell.x < GRID_SIZE && cell.y < GRID_SIZE;
}

function chooseFood(body, random) {
  const freeCells = [];
  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      if (!body.some((segment) => segment.x === x && segment.y === y)) {
        freeCells.push({ x, y });
      }
    }
  }
  if (freeCells.length === 0) return null;
  return freeCells[Math.floor(random() * freeCells.length)];
}

export function createSnakeState(random = Math.random) {
  const body = [{ x: 10, y: 10 }, { x: 9, y: 10 }];
  return {
    body,
    direction: "right",
    food: chooseFood(body, random),
    score: 0,
    over: false
  };
}

export function turnSnake(state, direction) {
  if (!DIRECTIONS[direction] || state.over || OPPOSITES[state.direction] === direction) {
    return state;
  }
  return { ...state, direction };
}

export function stepSnake(state, random = Math.random) {
  if (state.over) return state;

  const vector = DIRECTIONS[state.direction];
  const head = {
    x: state.body[0].x + vector.x,
    y: state.body[0].y + vector.y
  };
  const eatsFood = head.x === state.food?.x && head.y === state.food?.y;
  const collisionBody = eatsFood ? state.body : state.body.slice(0, -1);
  const hitsWall = head.x < 0 || head.y < 0 || head.x >= GRID_SIZE || head.y >= GRID_SIZE;
  const hitsBody = collisionBody.some((segment) => segment.x === head.x && segment.y === head.y);

  if (hitsWall || hitsBody) return { ...state, over: true };

  const body = [head, ...state.body];
  if (!eatsFood) body.pop();
  const food = eatsFood ? chooseFood(body, random) : state.food;

  return {
    ...state,
    body,
    food,
    score: state.score + (eatsFood ? 10 : 0),
    over: eatsFood && food === null
  };
}

export function createMemoryDeck(random = Math.random) {
  const deck = [...MEMORY_SYMBOLS, ...MEMORY_SYMBOLS]
    .map((symbol, id) => ({ id, symbol }));

  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [deck[index], deck[swapIndex]] = [deck[swapIndex], deck[index]];
  }
  return deck;
}

export function getTicTacToeWinner(board) {
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
  ];
  for (const [first, second, third] of lines) {
    if (board[first] && board[first] === board[second] && board[first] === board[third]) {
      return board[first];
    }
  }
  return null;
}

export function isValidSnakeState(state) {
  if (!state || !Array.isArray(state.body) || state.body.length === 0
    || state.body.length > GRID_SIZE * GRID_SIZE
    || !state.body.every(isCell)
    || new Set(state.body.map(({ x, y }) => `${x},${y}`)).size !== state.body.length
    || !["up", "right", "down", "left"].includes(state.direction)
    || (state.food !== null && !isCell(state.food))
    || !Number.isInteger(state.score) || state.score < 0
    || typeof state.over !== "boolean") return false;
  return !state.food || !state.body.some(({ x, y }) => x === state.food.x && y === state.food.y);
}

export function isValidMemoryState(state) {
  if (!state || !Array.isArray(state.deck) || state.deck.length !== 16
    || !Array.isArray(state.matched) || !Array.isArray(state.openCards)
    || state.openCards.length > 2
    || !Number.isInteger(state.moves) || state.moves < 0) return false;

  const ids = new Set();
  const symbolCounts = new Map();
  for (const card of state.deck) {
    if (!Number.isInteger(card.id) || card.id < 0 || card.id >= 16
      || typeof card.symbol !== "string" || !MEMORY_SYMBOLS.includes(card.symbol)) return false;
    ids.add(card.id);
    symbolCounts.set(card.symbol, (symbolCounts.get(card.symbol) || 0) + 1);
  }
  if (ids.size !== 16 || [...symbolCounts.values()].some((count) => count !== 2)) return false;

  const validIndices = (indices) => indices.every((index) => Number.isInteger(index)
    && index >= 0 && index < 16);
  return validIndices(state.matched) && validIndices(state.openCards)
    && new Set(state.matched).size === state.matched.length
    && new Set(state.openCards).size === state.openCards.length
    && state.openCards.every((index) => !state.matched.includes(index));
}

export function isValidTicTacToeState(state) {
  if (!state || !Array.isArray(state.board) || state.board.length !== 9
    || !state.board.every((mark) => mark === "" || mark === "X" || mark === "O")
    || !["X", "O"].includes(state.currentPlayer)
    || typeof state.finished !== "boolean") return false;
  return state.finished === Boolean(getTicTacToeWinner(state.board) || state.board.every(Boolean));
}

export function isValidRockPaperScissorsState(state) {
  const choices = ["rock", "paper", "scissors"];
  return Boolean(state)
    && Number.isInteger(state.rounds) && state.rounds >= 0
    && Number.isInteger(state.wins) && state.wins >= 0
    && Number.isInteger(state.losses) && state.losses >= 0
    && Number.isInteger(state.ties) && state.ties >= 0
    && state.rounds === state.wins + state.losses + state.ties
    && ((state.rounds === 0 && state.lastPlayer === null && state.lastArcade === null)
      || (choices.includes(state.lastPlayer) && choices.includes(state.lastArcade)));
}

function spawn2048Tile(board, random) {
  const emptyCells = [];
  board.forEach((value, index) => {
    if (value === 0) emptyCells.push(index);
  });
  if (emptyCells.length === 0) return board;

  const next = [...board];
  const cell = emptyCells[Math.floor(random() * emptyCells.length)];
  next[cell] = random() < .1 ? 4 : 2;
  return next;
}

function is2048Over(board) {
  if (board.includes(0)) return false;
  for (let row = 0; row < GRID_2048_SIZE; row += 1) {
    for (let column = 0; column < GRID_2048_SIZE; column += 1) {
      const index = row * GRID_2048_SIZE + column;
      if (
        (column < GRID_2048_SIZE - 1 && board[index] === board[index + 1])
        || (row < GRID_2048_SIZE - 1 && board[index] === board[index + GRID_2048_SIZE])
      ) return false;
    }
  }
  return true;
}

export function create2048State(random = Math.random) {
  let board = Array(GRID_2048_CELLS).fill(0);
  board = spawn2048Tile(board, random);
  board = spawn2048Tile(board, random);
  return { board, score: 0, over: false };
}

function merge2048Line(line) {
  const compact = line.filter(Boolean);
  const merged = [];
  let score = 0;
  for (let index = 0; index < compact.length; index += 1) {
    if (compact[index] === compact[index + 1]) {
      const value = compact[index] * 2;
      merged.push(value);
      score += value;
      index += 1;
    } else {
      merged.push(compact[index]);
    }
  }
  return {
    values: [...merged, ...Array(GRID_2048_SIZE - merged.length).fill(0)],
    score
  };
}

export function move2048(state, direction, random = Math.random) {
  if (!GAME_2048_DIRECTIONS.has(direction) || state.over) return state;
  const board = [...state.board];
  let score = state.score;

  for (let lineIndex = 0; lineIndex < GRID_2048_SIZE; lineIndex += 1) {
    const indices = Array.from({ length: GRID_2048_SIZE }, (_, offset) => {
      if (direction === "left") return lineIndex * GRID_2048_SIZE + offset;
      if (direction === "right") return lineIndex * GRID_2048_SIZE + GRID_2048_SIZE - offset - 1;
      if (direction === "up") return offset * GRID_2048_SIZE + lineIndex;
      return (GRID_2048_SIZE - offset - 1) * GRID_2048_SIZE + lineIndex;
    });
    const line = indices.map((index) => board[index]);
    const result = merge2048Line(line);
    score += result.score;
    indices.forEach((index, offset) => {
      board[index] = result.values[offset];
    });
  }

  if (board.every((value, index) => value === state.board[index])) return state;
  const nextBoard = spawn2048Tile(board, random);
  return { board: nextBoard, score, over: is2048Over(nextBoard) };
}

export function isValid2048State(state) {
  return Boolean(state)
    && Array.isArray(state.board) && state.board.length === GRID_2048_CELLS
    && state.board.every((value) => Number.isSafeInteger(value) && value >= 0
      && (value === 0 || Number.isInteger(Math.log2(value))))
    && Number.isInteger(state.score) && state.score >= 0
    && typeof state.over === "boolean";
}
