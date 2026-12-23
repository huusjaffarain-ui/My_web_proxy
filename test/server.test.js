import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  GRID_2048_CELLS,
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
} from "../public/game-logic.js";
import { loadProgress, saveProgress } from "../public/progress.js";
import { createApp } from "../server.js";

async function startServer() {
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

test("serves the arcade homepage, game modules, and health endpoint", async (t) => {
  const server = await startServer();
  t.after(() => server.close());

  const health = await fetch(`${server.origin}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  const homepage = await fetch(server.origin);
  const html = await homepage.text();
  assert.equal(homepage.status, 200);
  for (const game of ["Neon Snake", "Memory Match", "2048", "Tic-Tac-Toe", "Rock Paper Scissors"]) {
    assert.ok(html.includes(game), `${game} should be in the arcade`);
  }
  assert.match(html, /id="game-dialog"/);
  assert.match(html, /id="save-game"/);
  assert.match(html, /data-game="2048"/);

  for (const asset of ["/app.js", "/game-logic.js", "/progress.js"]) {
    const response = await fetch(`${server.origin}${asset}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /javascript/);
    if (asset === "/app.js") {
      assert.match(await response.text(), /data-tile-direction="up"/);
    }
  }
});

test("does not expose the old proxy endpoint", async (t) => {
  const server = await startServer();
  t.after(() => server.close());

  const response = await fetch(
    `${server.origin}/proxy?url=${encodeURIComponent("https://example.com/")}`
  );
  assert.equal(response.status, 404);
  assert.equal(await response.text(), "Not found");
});

test("snake turns reject direct reversals and the snake stops at a wall", () => {
  const state = createSnakeState(() => 0);
  assert.equal(turnSnake(state, "left"), state);
  assert.equal(turnSnake(state, "up").direction, "up");

  const atWall = {
    body: [{ x: GRID_SIZE - 1, y: 0 }],
    direction: "right",
    food: { x: 0, y: 0 },
    score: 0,
    over: false
  };
  assert.equal(stepSnake(atWall).over, true);
});

test("snake grows and scores when it eats", () => {
  const state = {
    body: [{ x: 1, y: 0 }, { x: 0, y: 0 }],
    direction: "right",
    food: { x: 2, y: 0 },
    score: 0,
    over: false
  };

  const next = stepSnake(state, () => 0);
  assert.equal(next.score, 10);
  assert.equal(next.body.length, 3);
  assert.deepEqual(next.body[0], { x: 2, y: 0 });
});

test("memory deck contains eight pairs and unique cards", () => {
  const deck = createMemoryDeck(() => 0);
  const counts = new Map();
  for (const card of deck) counts.set(card.symbol, (counts.get(card.symbol) || 0) + 1);

  assert.equal(deck.length, 16);
  assert.equal(new Set(deck.map((card) => card.id)).size, 16);
  assert.deepEqual([...counts.values()], Array(8).fill(2));
});

test("tic-tac-toe detects a win and ignores unfinished boards", () => {
  assert.equal(getTicTacToeWinner(["X", "X", "X", "O", "", "O", "", "", ""]), "X");
  assert.equal(getTicTacToeWinner(["X", "O", "X", "", "", "", "O", "", ""]), null);
});

test("2048 merges each tile once and leaves a full board unchanged when blocked", () => {
  const state = {
    board: [2, 2, 2, 2, ...Array(GRID_2048_CELLS - 4).fill(0)],
    score: 0,
    over: false
  };
  const moved = move2048(state, "left", () => 0);
  assert.deepEqual(moved.board.slice(0, 2), [4, 4]);
  assert.equal(moved.score, 8);

  const blocked = {
    board: [
      2, 4, 2, 4,
      4, 2, 4, 2,
      2, 4, 2, 4,
      4, 2, 4, 2
    ],
    score: 0,
    over: false
  };
  assert.equal(move2048(blocked, "left"), blocked);
});

test("2048 initial boards have a valid saved-state shape", () => {
  const state = create2048State(() => .5);
  assert.equal(state.board.length, GRID_2048_CELLS);
  assert.equal(state.board.filter(Boolean).length, 2);
  assert.equal(isValid2048State(state), true);
});

test("saved progress restores valid state and clears corrupt data", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
  const state = create2048State(() => .5);
  saveProgress(storage, "2048", state);
  assert.deepEqual(loadProgress(storage, "2048", isValid2048State), {
    state,
    corrupt: false
  });

  const key = [...values.keys()][0];
  storage.setItem(key, "{broken");
  assert.deepEqual(loadProgress(storage, "2048", isValid2048State), {
    state: null,
    corrupt: true
  });
  assert.equal(storage.getItem(key), null);
});

test("initial save snapshots round-trip for every game", () => {
  const snapshots = [
    ["snake", createSnakeState(() => .5), isValidSnakeState],
    ["memory", { deck: createMemoryDeck(() => .5), matched: [], openCards: [], moves: 0 }, isValidMemoryState],
    ["2048", create2048State(() => .5), isValid2048State],
    ["tic", { board: Array(9).fill(""), currentPlayer: "X", finished: false }, isValidTicTacToeState],
    ["rps", {
      rounds: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      lastPlayer: null,
      lastArcade: null
    }, isValidRockPaperScissorsState]
  ];
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };

  for (const [gameId, snapshot, validate] of snapshots) {
    assert.equal(validate(snapshot), true);
    saveProgress(storage, gameId, snapshot);
    assert.deepEqual(loadProgress(storage, gameId, validate), {
      state: snapshot,
      corrupt: false
    });
  }
});
