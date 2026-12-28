// Competitive Solitaire (race): each player has their own Klondike deal. First to clear wins.
const { randomInt } = require('crypto');
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };
const red = c => [1, 2].includes((c / 13) | 0); // suits: spade, heart, diamond, club
const rank = c => c % 13;
const suit = c => (c / 13) | 0;

function dealBoard() {
  const d = shuffle([...Array(52).keys()]);
  const tab = [];
  for (let i = 0; i < 7; i++) {
    const cards = d.splice(0, i + 1);
    tab.push({ cards, up: i });
  }
  return { stock: d, waste: [], found: [[], [], [], []], tab, moves: 0, done: false };
}

function cloneBoard(b) {
  return {
    stock: [...b.stock], waste: [...b.waste],
    found: b.found.map(f => [...f]),
    tab: b.tab.map(col => ({ cards: [...col.cards], up: col.up })),
    moves: b.moves, done: b.done
  };
}

function isWon(b) {
  return b.found.every(f => f.length === 13);
}

module.exports = io => {
  const nsp = io.of('/solitaire'), tables = new Map();

  function publicBoard(b, full) {
    return {
      stock: b.stock.length, waste: b.waste.length ? b.waste.at(-1) : null,
      found: b.found.map(f => f.length ? f.at(-1) : null),
      tab: b.tab.map(col => ({
        cards: full ? col.cards : col.cards.map((c, i) => i >= col.up ? c : -1),
        up: col.up, n: col.cards.length
      })),
      moves: b.moves, done: b.done
    };
  }

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, phase: t.phase, msg: t.msg, you, winner: t.winner,
        seats: t.seats.map((s, i) => ({
          name: s.name, av: s.av, moves: s.board.moves, done: s.board.done,
          board: i === you ? publicBoard(s.board, true) : publicBoard(s.board, false)
        }))
      });
    });
  }

  function checkWin(t, s) {
    if (!isWon(s.board)) return;
    s.board.done = true;
    if (t.phase === 'racing' && t.winner == null) {
      t.winner = s.name;
      t.phase = 'results';
      t.msg = s.name + ' finished first!';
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
        table = { code, seats: [], phase: 'waiting', msg: 'Waiting for racers (2–4).', winner: null };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        if (table.seats.length >= 4) return sock.emit('full');
        if (table.phase !== 'waiting') return sock.emit('full');
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        s = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, board: dealBoard() };
        table.seats.push(s);
      } else s.id = sock.id;
      t = table; clearTimeout(t.empty);
      send(t);
    });

    sock.on('start', () => {
      if (!t || t.phase === 'racing' || t.seats.length < 1) return;
      for (const s of t.seats) s.board = dealBoard();
      t.phase = 'racing'; t.winner = null; t.msg = 'Race! First to clear foundations wins.';
      send(t);
    });

    sock.on('draw', () => {
      if (!t || t.phase !== 'racing') return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (!s || s.board.done) return;
      const b = s.board;
      if (b.stock.length) { b.waste.push(b.stock.pop()); b.moves++; }
      else if (b.waste.length) { b.stock = b.waste.reverse(); b.waste = []; b.moves++; }
      checkWin(t, s); send(t);
    });

    sock.on('move', d => {
      const { from, to } = d || {};
      if (!from || !to || !t || t.phase !== 'racing') return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (!s || s.board.done) return;
      const b = s.board;
      // from: {pile:'waste'|'tab', col?, idx?}  to: {pile:'found'|'tab', col?}
      let card, remove;
      if (from.pile === 'waste') {
        if (!b.waste.length) return;
        card = b.waste.at(-1);
        remove = () => b.waste.pop();
      } else if (from.pile === 'tab') {
        const col = b.tab[from.col];
        if (!col || !Number.isInteger(from.idx) || from.idx < col.up) return;
        const stack = col.cards.slice(from.idx);
        if (to.pile === 'found' && stack.length !== 1) return;
        if (to.pile === 'found') {
          card = stack[0];
          const f = b.found[suit(card)];
          if ((!f.length && rank(card) === 0) || (f.length && rank(f.at(-1)) === rank(card) - 1 && suit(f.at(-1)) === suit(card))) {
            col.cards.pop();
            if (col.up >= col.cards.length) col.up = Math.max(0, col.cards.length - 1);
            f.push(card); b.moves++; checkWin(t, s); return send(t);
          }
          return;
        }
        if (to.pile === 'tab') {
          const dest = b.tab[to.col];
          if (!dest || to.col === from.col) return;
          const top = dest.cards.at(-1);
          const ok = (!dest.cards.length && rank(stack[0]) === 12) ||
            (top != null && red(stack[0]) !== red(top) && rank(stack[0]) === rank(top) - 1);
          if (!ok) return;
          dest.cards.push(...col.cards.splice(from.idx));
          if (col.up >= col.cards.length) col.up = Math.max(0, col.cards.length - 1);
          b.moves++; checkWin(t, s); return send(t);
        }
        return;
      } else return;

      if (to.pile === 'found' && card != null) {
        const f = b.found[suit(card)];
        if ((!f.length && rank(card) === 0) || (f.length && rank(f.at(-1)) === rank(card) - 1 && suit(f.at(-1)) === suit(card))) {
          remove(); f.push(card); b.moves++; checkWin(t, s); return send(t);
        }
      }
      if (to.pile === 'tab' && card != null) {
        const dest = b.tab[to.col];
        if (!dest) return;
        const top = dest.cards.at(-1);
        const ok = (!dest.cards.length && rank(card) === 12) ||
          (top != null && red(card) !== red(top) && rank(card) === rank(top) - 1);
        if (!ok) return;
        remove(); dest.cards.push(card); b.moves++; checkWin(t, s); return send(t);
      }
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = t.seats.find(x => x.token === token && x.id === sock.id);
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) t.empty = setTimeout(() => tables.delete(t.code), 60000);
    });
  });

  return () => [...tables.keys()];
};
