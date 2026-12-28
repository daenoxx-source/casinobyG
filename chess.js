// Chess rules: check, checkmate, stalemate, castling, en passant, promotion to queen.
const table = require('./board');
const BACK = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const LINES = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
LINES.q = [...LINES.b, ...LINES.r];
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const on = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const at = (b, r, c) => (on(r, c) ? b[r][c] : null);

function fresh() {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  BACK.forEach((t, i) => {
    board[0][i] = { t, w: false }; board[1][i] = { t: 'p', w: false };
    board[6][i] = { t: 'p', w: true }; board[7][i] = { t, w: true };
  });
  return { board, white: true, ep: null, quiet: 0 };
}

function attacked(b, r, c, byWhite) {
  const is = (y, x, t) => { const p = at(b, y, x); return p && p.w === byWhite && p.t === t; };
  const pr = r + (byWhite ? 1 : -1);
  if (is(pr, c - 1, 'p') || is(pr, c + 1, 'p')) return true;
  if (KNIGHT.some(([y, x]) => is(r + y, c + x, 'n'))) return true;
  for (const [y, x] of LINES.q) {
    if (is(r + y, c + x, 'k')) return true;
    for (let i = 1; on(r + y * i, c + x * i); i++) {
      const p = b[r + y * i][c + x * i];
      if (!p) continue;
      if (p.w === byWhite && (p.t === 'q' || p.t === (y && x ? 'b' : 'r'))) return true;
      break;
    }
  }
  return false;
}

function inCheck(b, white) {
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++)
    if (b[r][c]?.t === 'k' && b[r][c].w === white) return attacked(b, r, c, !white);
  return false;
}

function pseudo(g) {
  const b = g.board, w = g.white, out = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = b[r][c];
    if (!p || p.w !== w) continue;
    const add = (y, x, extra) => out.push({ from: [r, c], to: [y, x], capture: !!b[y][x], ...extra });
    const step = (y, x) => on(y, x) && b[y][x]?.w !== w && add(y, x);
    if (p.t === 'p') {
      const d = w ? -1 : 1;
      if (on(r + d, c) && !b[r + d][c]) {
        add(r + d, c);
        if (r === (w ? 6 : 1) && !b[r + 2 * d][c]) add(r + 2 * d, c, { double: true });
      }
      for (const x of [c - 1, c + 1]) {
        if (!on(r + d, x)) continue;
        if (b[r + d][x] && b[r + d][x].w !== w) add(r + d, x);
        else if (g.ep && g.ep[0] === r + d && g.ep[1] === x) add(r + d, x, { passant: true, capture: true });
      }
    } else if (p.t === 'n') KNIGHT.forEach(([y, x]) => step(r + y, c + x));
    else if (p.t === 'k') {
      LINES.q.forEach(([y, x]) => step(r + y, c + x));
      const home = w ? 7 : 0;
      if (!p.moved && r === home && c === 4 && !attacked(b, home, 4, !w)) {
        for (const [rook, to, pass, empty] of [[7, 6, 5, [5, 6]], [0, 2, 3, [1, 2, 3]]]) {
          const x = b[home][rook];
          if (x && x.t === 'r' && x.w === w && !x.moved && empty.every(i => !b[home][i]) && !attacked(b, home, pass, !w))
            add(home, to, { castle: [rook, pass] });
        }
      }
    } else for (const [y, x] of LINES[p.t]) {
      for (let i = 1; on(r + y * i, c + x * i); i++) {
        step(r + y * i, c + x * i);
        if (b[r + y * i][c + x * i]) break;
      }
    }
  }
  return out;
}

function play(g, m) {
  const board = g.board.map(row => row.slice());
  const [r, c] = m.from, [y, x] = m.to, p = { ...board[r][c], moved: true };
  if (m.passant) board[r][x] = null;
  if (m.castle) { const [rook, pass] = m.castle; board[r][pass] = { ...board[r][rook], moved: true }; board[r][rook] = null; }
  if (p.t === 'p' && (y === 0 || y === 7)) p.t = 'q';
  board[y][x] = p; board[r][c] = null;
  return { board, white: !g.white, ep: m.double ? [(r + y) / 2, c] : null, quiet: m.capture || g.board[r][c].t === 'p' ? 0 : g.quiet + 1, last: [m.from, m.to] };
}

const moves = g => pseudo(g).filter(m => !inCheck(play(g, m).board, g.white));
const stuck = g => (inCheck(g.board, g.white) ? 'loss' : 'draw');

function result(g) {
  if (!moves(g).length) return stuck(g) === 'draw' ? 'draw' : g.white ? 'b' : 'w';
  const left = g.board.flat().filter(p => p && p.t !== 'k');
  if (g.quiet >= 100 || !left.length || (left.length === 1 && 'nb'.includes(left[0].t))) return 'draw';
  return null;
}

function score(g) {
  let s = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = g.board[r][c];
    if (!p) continue;
    let v = VALUE[p.t];
    const centre = 6 - Math.abs(3.5 - r) - Math.abs(3.5 - c);
    if (p.t === 'n' || p.t === 'b') v += centre * 8;
    if (p.t === 'p') v += (p.w ? 6 - r : r - 1) * 6 + centre * 3;
    s += p.w === g.white ? v : -v;
  }
  return s;
}

const rules = {
  fresh, moves, play, result, stuck, score,
  order: (g, m) => 10 * (VALUE[g.board[m.to[0]][m.to[1]]?.t] || 100) - (VALUE[g.board[m.from[0]][m.from[1]].t] || 0),
  turnValue: g => g.white,
  note: g => (inCheck(g.board, g.white) ? ' Check!' : ''),
  best: (g, depth, noise) => table.search(rules, g, depth, noise)
};
module.exports = io => table(io, '/chess', rules);
module.exports.rules = rules;
