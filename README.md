# Pixel Play Arcade

A responsive mini-arcade built with HTML, CSS, and JavaScript. Games run locally in the browser; there are no third-party game embeds, accounts, or external game assets.

## Games

- **Neon Snake** — collect food and avoid the walls and your tail. Use arrow keys, WASD, swipe, or on-screen direction buttons.
- **Memory Match** — find all eight matching pairs.
- **2048** — slide matching tiles with swipes, arrow keys, or on-screen controls.
- **Tic-Tac-Toe** — local two-player play on one device.
- **Rock Paper Scissors** — choose a move and play against the arcade.

The game library uses a console-inspired horizontal layout with a **Continue playing** shelf. Game boards and scores auto-save locally in the browser, and each game also has a manual **Save progress** button. Saves stay on that browser/device; they are not synced between devices.

## Run locally

Requirements: Node.js 20.18 or later.

```sh
npm install
npm test
npm start
```

Open `http://localhost:3000`. To choose another port, set `PORT` before starting. `npm run dev` starts the app with Node's watch mode.

## Deploy on Render

1. Create a Render **Web Service** connected to this repository.
2. Set the build command to `npm install`.
3. Set the start command to `npm start`.
4. Set the health-check path to `/health`.

The app listens on `0.0.0.0` and uses Render's `PORT` environment variable (falling back to port `3000`). It serves the arcade as static files; game state runs in each visitor's browser.

## Checks

```sh
npm run check
npm test
```
