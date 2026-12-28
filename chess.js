// Chess 1v1 multiplayer, in memory only. Lightweight piece movement (no full check detection).
const { randomInt } = require('crypto');

const BACK = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

function freshBoard() {
  const b = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (let i = 0; i < 8; i++) {
    b[0][i] = { t: BACK[i], w: false };
    b[1][i] = { t: 'p', w: false };
    b[6][i] = { t: 'p', w: true };
    b[7][i] = { t: BACK[i], w: true };
  }
  return b;
}

function clone(b) { return b.map(row => row.map(c => c ? { ...c } : null)); }

module.exports = io => {
  const nsp = io.of('/chess'), tables = new Map();

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, phase: t.phase, turn: t.turn, msg: t.msg, you,
        board: t.board, winner: t.winner,
        seats: t.seats.map(s => ({ name: s.name, av: s.av, color: s.color }))
      });
    });
  }

  function pathClear(b, r1, c1, r2, c2) {
    const dr = Math.sign(r2 - r1), dc = Math.sign(c2 - c1);
    let r = r1 + dr, c = c1 + dc;
    while (r !== r2 || c !== c2) {
      if (b[r][c]) return false;
      r += dr; c += dc;
    }
    return true;
  }

  function canMove(b, r1, c1, r2, c2, white) {
    if (r2 < 0 || r2 > 7 || c2 < 0 || c2 > 7) return false;
    const p = b[r1][c1];
    if (!p || p.w !== white) return false;
    const dest = b[r2][c2];
    if (dest && dest.w === white) return false;
    const dr = r2 - r1, dc = c2 - c1, adr = Math.abs(dr), adc = Math.abs(dc);
    switch (p.t) {
      case 'p': {
        const dir = white ? -1 : 1;
        if (dc === 0 && !dest) {
          if (dr === dir) return true;
          if (dr === 2 * dir && !b[r1 + dir][c1] && r1 === (white ? 6 : 1)) return true;
        }
        if (adr === 1 && adc === 1 && dest && dest.w !== white) return true;
        return false;
      }
      case 'n': return (adr === 2 && adc === 1) || (adr === 1 && adc === 2);
      case 'b': return adr === adc && pathClear(b, r1, c1, r2, c2);
      case 'r': return (dr === 0 || dc === 0) && pathClear(b, r1, c1, r2, c2);
      case 'q': return ((dr === 0 || dc === 0) || adr === adc) && pathClear(b, r1, c1, r2, c2);
      case 'k': return adr <= 1 && adc <= 1;
      default: return false;
    }
  }

  nsp.on('connection', sock => {
    let t, token;
    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return sock.emit('missing');
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        table = { code, seats: [], phase: 'waiting', board: freshBoard(), turn: true, msg: 'Waiting for opponent.', winner: null };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        if (table.seats.length >= 2) return sock.emit('full');
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        const color = table.seats.length === 0 ? 'w' : 'b';
        s = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, color };
        table.seats.push(s);
      } else s.id = sock.id;
      t = table;
      if (t.seats.length === 2 && t.phase === 'waiting') {
        t.phase = 'playing'; t.msg = 'White to move.';
      }
      send(t);
    });

    sock.on('move', ({ from, to }) => {
      if (!t || t.phase !== 'playing') return;
      const you = t.seats.find(x => x.token === token && x.id === sock.id);
      if (!you) return;
      const white = you.color === 'w';
      if (white !== t.turn) return;
      const [r1, c1] = from, [r2, c2] = to;
      if (!canMove(t.board, r1, c1, r2, c2, white)) return;
      const captured = t.board[r2][c2];
      t.board[r2][c2] = t.board[r1][c1];
      t.board[r1][c1] = null;
      // promote
      if (t.board[r2][c2].t === 'p' && (r2 === 0 || r2 === 7)) t.board[r2][c2].t = 'q';
      if (captured && captured.t === 'k') {
        t.phase = 'results'; t.winner = you.name; t.msg = you.name + ' wins!';
        return send(t);
      }
      t.turn = !t.turn;
      t.msg = (t.turn ? 'White' : 'Black') + ' to move.';
      send(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) tables.delete(t.code);
    });
  });

  return () => [...tables.keys()];
};
