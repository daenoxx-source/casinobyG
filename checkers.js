// Checkers 1v1 multiplayer, in memory only.
module.exports = io => {
  const nsp = io.of('/checkers'), tables = new Map();

  function freshBoard() {
    return Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => {
      if ((r + c) % 2 === 0) return null;
      if (r < 3) return 'b';
      if (r > 4) return 'w';
      return null;
    }));
  }

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, phase: t.phase, turn: t.turn, msg: t.msg, you, winner: t.winner,
        board: t.board,
        seats: t.seats.map(s => ({ name: s.name, av: s.av, color: s.color }))
      });
    });
  }

  function count(b, color) {
    let n = 0;
    for (const row of b) for (const p of row) {
      if (color === 'w' && (p === 'w' || p === 'W')) n++;
      if (color === 'b' && (p === 'b' || p === 'B')) n++;
    }
    return n;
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
        table = { code, seats: [], phase: 'waiting', board: freshBoard(), turn: 'w', msg: 'Waiting for opponent.', winner: null };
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
      if (!you || you.color !== t.turn) return;
      const [r1, c1] = from, [r2, c2] = to;
      if (r2 < 0 || r2 > 7 || c2 < 0 || c2 > 7) return;
      const piece = t.board[r1][c1];
      if (!piece) return;
      const isW = piece === 'w' || piece === 'W';
      const isB = piece === 'b' || piece === 'B';
      if (you.color === 'w' && !isW) return;
      if (you.color === 'b' && !isB) return;
      if (t.board[r2][c2]) return;
      const dr = r2 - r1, dc = c2 - c1;
      const king = piece === 'W' || piece === 'B';
      // simple step
      if (Math.abs(dr) === 1 && Math.abs(dc) === 1) {
        if (!king) {
          if (isW && dr !== -1) return;
          if (isB && dr !== 1) return;
        }
        t.board[r2][c2] = piece;
        t.board[r1][c1] = null;
      } else if (Math.abs(dr) === 2 && Math.abs(dc) === 2) {
        const mr = r1 + dr / 2, mc = c1 + dc / 2;
        const mid = t.board[mr][mc];
        if (!mid) return;
        if (isW && !(mid === 'b' || mid === 'B')) return;
        if (isB && !(mid === 'w' || mid === 'W')) return;
        if (!king) {
          if (isW && dr !== -2) return;
          if (isB && dr !== 2) return;
        }
        t.board[r2][c2] = piece;
        t.board[r1][c1] = null;
        t.board[mr][mc] = null;
      } else return;

      // promote
      if (t.board[r2][c2] === 'w' && r2 === 0) t.board[r2][c2] = 'W';
      if (t.board[r2][c2] === 'b' && r2 === 7) t.board[r2][c2] = 'B';

      if (count(t.board, 'w') === 0) {
        t.phase = 'results'; t.winner = t.seats.find(s => s.color === 'b')?.name; t.msg = t.winner + ' wins!';
        return send(t);
      }
      if (count(t.board, 'b') === 0) {
        t.phase = 'results'; t.winner = t.seats.find(s => s.color === 'w')?.name; t.msg = t.winner + ' wins!';
        return send(t);
      }
      t.turn = t.turn === 'w' ? 'b' : 'w';
      t.msg = (t.turn === 'w' ? 'White' : 'Black') + ' to move.';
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
