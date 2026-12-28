// Shared 1v1 table for Chess and Checkers: rooms, turns, computer opponent, rematch.
const { opening, HOLD } = require('./turns');
const BOT = { token: 'bot', id: null, name: 'Computer', av: '🤖', bot: true };
const DEPTH = { Easy: 1, Normal: 2, Advanced: 3 };

module.exports = (io, path, rules) => {
  const nsp = io.of(path), tables = new Map();
  const colorOf = w => (w ? 'w' : 'b');

  function send(t) {
    const g = t.game, legal = t.phase === 'playing' ? rules.moves(g) : [];
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, opening: t.opening, win: t.win || null, phase: t.phase, turn: rules.turnValue(g), msg: t.msg, you, winner: t.winner,
        board: g.board, last: g.last || null,
        legal: me.color === colorOf(g.white) ? legal.map(m => [m.from, m.to]) : [],
        seats: t.seats.map(s => ({ name: s.name, av: s.av, color: s.color, bot: !!s.bot }))
      });
    });
  }

  function settle(t) {
    const g = t.game, end = rules.result(g);
    if (!end) {
      t.msg = (g.white ? 'White' : 'Black') + ' to move.' + (rules.note ? rules.note(g) : '');
      return;
    }
    t.phase = 'results'; t.ended = Date.now(); t.win = end;
    if (end === 'draw') { t.winner = null; t.msg = 'Draw.'; return; }
    t.winner = t.seats.find(s => s.color === end)?.name;
    t.msg = t.winner + ' wins!';
  }

  function apply(t, move) {
    t.game = rules.play(t.game, move);
    settle(t); send(t); think(t);
  }

  function think(t) {
    clearTimeout(t.timer);
    if (t.phase !== 'playing') return;
    const s = t.seats.find(x => x.color === colorOf(t.game.white));
    if (!s?.bot) return;
    t.timer = setTimeout(() => {
      if (tables.get(t.code) === t) apply(t, rules.best(t.game, DEPTH[t.level] || 2));
    }, +process.env.THINK || 800);
  }

  function begin(t) {
    // the drawn player takes White, which moves first
    t.opening = opening(t.seats.map((s, seat) => ({ seat, name: s.name })));
    t.seats.forEach((s, i) => { s.color = i === t.opening.seat ? 'w' : 'b'; });
    t.phase = 'playing'; t.winner = null; t.win = null; t.msg = 'White to move.';
    send(t); think(t);
  }

  nsp.on('connection', sock => {
    let t, token;
    const me = () => t?.seats.find(x => x.token === token && x.id === sock.id);

    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return sock.emit('missing');
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        if (tables.size >= 100) return sock.emit('full');
        table = { code, seats: [], phase: 'waiting', game: rules.fresh(), msg: 'Waiting for an opponent.', winner: null, level: m.level };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        const person = { token, name: String(m.name || 'Player').slice(0, 12), av };
        const bot = table.seats.findIndex(x => x.bot); // a friend takes over the computer's seat
        if (bot >= 0) table.seats[bot] = s = { ...person, color: table.seats[bot].color };
        else if (table.seats.length < 2) table.seats.push(s = { ...person, color: table.seats.length ? 'b' : 'w' });
        else return sock.emit('full');
      }
      s.id = sock.id; t = table; clearTimeout(t.empty);
      if (t.seats.length === 2 && t.phase === 'waiting') return begin(t);
      send(t);
    });

    sock.on('bots', () => {
      if (!me() || t.phase !== 'waiting' || t.seats.length !== 1) return;
      t.seats.push({ ...BOT, color: 'b' }); begin(t);
    });

    sock.on('move', d => {
      const you = me();
      if (!you || !d || t.phase !== 'playing' || you.color !== colorOf(t.game.white)) return;
      const same = (a, b) => Array.isArray(b) && a[0] === b[0] && a[1] === b[1];
      const move = rules.moves(t.game).find(x => same(x.from, d.from) && same(x.to, d.to));
      if (move) apply(t, move);
    });

    sock.on('again', () => {
      if (!me() || t.phase !== 'results' || Date.now() - t.ended < HOLD) return;
      t.game = rules.fresh(); begin(t);
    });

    sock.on('disconnect', () => {
      const s = me(); if (!s) return;
      s.id = null;
      if (t.seats.every(x => !x.id)) t.empty = setTimeout(() => { clearTimeout(t.timer); tables.delete(t.code); }, 60000);
    });
  });

  return () => [...tables.keys()];
};

// Alpha-beta search used by both board games.
module.exports.search = (rules, game, depth) => {
  let nodes = 0;
  function walk(g, d, a, b, ply) {
    const moves = rules.moves(g);
    if (!moves.length) return rules.stuck(g) === 'draw' ? 0 : -100000 + ply;
    const noisy = moves.filter(m => m.capture);
    if (d <= 0) {
      const stand = rules.score(g);
      if (!noisy.length || d <= -2 || ++nodes > 20000) return stand;
      if (stand >= b) return stand;
      a = Math.max(a, stand);
    }
    if (rules.order) noisy.sort((x, y) => rules.order(g, y) - rules.order(g, x));
    const list = d <= 0 ? noisy : [...noisy, ...moves.filter(m => !m.capture)];
    for (const m of list) {
      const next = rules.play(g, m);
      const v = next.white === g.white
        ? walk(next, d - 1, a, b, ply + 1) // checkers double jump: same player
        : -walk(next, d - 1, -b, -a, ply + 1);
      if (v >= b) return v;
      a = Math.max(a, v);
    }
    return a;
  }
  let best = [], top = -Infinity;
  for (const m of rules.moves(game)) {
    const next = rules.play(game, m);
    const noise = Math.random() * (depth === 1 ? 120 : 8);
    const v = noise + (next.white === game.white
      ? walk(next, depth - 1, -Infinity, Infinity, 1)
      : -walk(next, depth - 1, -Infinity, Infinity, 1));
    if (v > top) { top = v; best = m; }
  }
  return best;
};
