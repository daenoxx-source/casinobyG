# casinobyG Patch Bundle v3

Complete bundle containing:
- `react-lobby/` (12 files: `index.tsx`, `styles.css`, and `games/*.tsx`)
- Root Node/Socket.io server & game modules (`package.json`, `README.md`, `server.js`, `turns.js`, `board.js`, `checkers.js`, `chess.js`, `inbetween.js`, `lucky9.js`, `poker.js`, `pusoy.js`, `solitaire.js`, `tongits.js`, `unggoy.js`)
- `public/index.html`

Applied server patches:
- `pusoy.js`: arrangement timeout updated from 180000 ms to 300000 ms.
- `server.js`: imported `HOLD`, reset `t.ended` on `betting(t)`, recorded `t.ended = Date.now()` in `finish(t)`, and added `HOLD`-gated `nextRound` handler.
