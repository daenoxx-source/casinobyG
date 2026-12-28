// Checkers (8x8): captures are compulsory and multi-jumps continue with the same piece.
const table = require('./board');

function fresh() {
  const board = Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) =>
    (r + c) % 2 === 0 ? null : r < 3 ? 'b' : r > 4 ? 'w' : null));
  return { board, white: true, must: null, quiet: 0 };
}

function moves(g) {
  const b = g.board, mine = g.white ? 'w' : 'b', jumps = [], steps = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = b[r][c];
    if (!p || p.toLowerCase() !== mine) continue;
    if (g.must && (g.must[0] !== r || g.must[1] !== c)) continue;
    if (p === 'W' || p === 'B') { // king: any distance, captures from afar
      for (const dr of [-1, 1]) for (const dc of [-1, 1]) {
        let over = null;
        for (let y = r + dr, x = c + dc; y >= 0 && y < 8 && x >= 0 && x < 8; y += dr, x += dc) {
          if (b[y][x]) {
            if (over || b[y][x].toLowerCase() === mine) break;
            over = [y, x];
          } else if (over) jumps.push({ from: [r, c], to: [y, x], over, capture: true });
          else steps.push({ from: [r, c], to: [y, x] });
        }
      }
      continue;
    }
    // Men step forward only, but can capture in all 4 diagonal directions for full multi-jump chains.
    const fwd = p === 'w' ? -1 : 1;
    for (const dr of [-1, 1]) for (const dc of [-1, 1]) {
      const y = r + dr, x = c + dc;
      if (y < 0 || y > 7 || x < 0 || x > 7) continue;
      if (!b[y][x]) { if (dr === fwd) steps.push({ from: [r, c], to: [y, x] }); continue; }
      const yy = y + dr, xx = x + dc;
      if (b[y][x].toLowerCase() !== mine && yy >= 0 && yy < 8 && xx >= 0 && xx < 8 && !b[yy][xx])
        jumps.push({ from: [r, c], to: [yy, xx], over: [y, x], capture: true });
    }
  }
  return jumps.length || g.must ? jumps : steps;
}

function play(g, m) {
  const board = g.board.map(row => row.slice());
  const [r, c] = m.from, [y, x] = m.to;
  let p = board[r][c];
  const man = p === 'w' || p === 'b';
  board[r][c] = null;
  if (m.over) board[m.over[0]][m.over[1]] = null;
  const crowned = man && y === (p === 'w' ? 0 : 7);
  if (crowned) p = p.toUpperCase();
  board[y][x] = p;
  const next = { board, white: g.white, must: m.to, quiet: m.over || man ? 0 : g.quiet + 1, last: [m.from, m.to], chainCount: (g.chainCount || 0) + (m.over ? 1 : 0) };
  if (m.over && !crowned && moves(next).length) return next; // keep jumping with the same piece
  next.white = !g.white; next.must = null; next.chainCount = 0;
  return next;
}

function score(g) {
  let s = 0;
  g.board.forEach((row, r) => row.forEach((p, c) => {
    if (!p) return;
    const white = p.toLowerCase() === 'w';
    let v = p === 'W' || p === 'B' ? 170 : 100 + (white ? 7 - r : r) * 4;
    if (c > 1 && c < 6 && r > 1 && r < 6) v += 5;
    s += white === g.white ? v : -v;
  }));
  return s;
}

const rules = {
  fresh, moves, play, score,
  stuck: () => 'loss',
  result: g => (!moves(g).length ? (g.white ? 'b' : 'w') : g.quiet >= 80 ? 'draw' : null),
  turnValue: g => (g.white ? 'w' : 'b'),
  note: g => (g.must ? ' Chain capture! Keep jumping with the same piece.' : moves(g)[0]?.capture ? ' A capture is compulsory.' : ''),
  best: (g, depth, noise) => table.search(rules, g, depth + 1, noise)
};
module.exports = io => table(io, '/checkers', rules);
module.exports.rules = rules;
