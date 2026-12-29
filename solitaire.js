// Solitaire, alone or as a race: each player has their own deal of the same variant. First to clear wins.
const { randomInt } = require('crypto');
const { HOLD } = require('./turns');
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };
// cards are 0..51; suits run spade, heart, diamond, club
const rank = c => c % 13;
const suit = c => (c / 13) | 0;
const red = c => suit(c) === 1 || suit(c) === 2;
const alternate = (a, b) => red(a) !== red(b) && rank(a) === rank(b) - 1; // a may sit on b
const sameDown = (a, b) => suit(a) === suit(b) && rank(a) === rank(b) - 1;
const deck = () => shuffle([...Array(52).keys()]);
const column = (cards, up) => ({ cards, up });

const VARIANTS = {
  klondike1: { name: 'Klondike, turn 1', level: 'Easy', family: 'klondike', turn: 1 },
  spider1: { name: 'Spider, 1 suit', level: 'Easy', family: 'spider', suits: 1 },
  freecell: { name: 'FreeCell', level: 'Medium', family: 'freecell' },
  klondike3: { name: 'Klondike, turn 3', level: 'Medium', family: 'klondike', turn: 3 },
  yukon: { name: 'Yukon', level: 'Hard', family: 'yukon' },
  spider2: { name: 'Spider, 2 suits', level: 'Hard', family: 'spider', suits: 2 },
  spider4: { name: 'Spider, 4 suits', level: 'Expert', family: 'spider', suits: 4 }
};

function dealBoard(key) {
  const v = VARIANTS[key], b = { stock: [], waste: [], found: [[], [], [], []], cells: [], tab: [], runs: [], moves: 0, done: false };
  if (v.family === 'spider') {
    const d = [];
    for (let k = 0; k < 8; k++) for (let r = 0; r < 13; r++) d.push((k % v.suits) * 13 + r);
    shuffle(d);
    for (let i = 0; i < 10; i++) { const n = i < 4 ? 6 : 5; b.tab.push(column(d.splice(0, n), n - 1)); }
    b.stock = d;
    return b;
  }
  const d = deck();
  if (v.family === 'freecell') {
    b.cells = [null, null, null, null];
    for (let i = 0; i < 8; i++) b.tab.push(column(d.splice(0, i < 4 ? 7 : 6), 0));
  } else if (v.family === 'yukon') {
    for (let i = 0; i < 7; i++) b.tab.push(column(d.splice(0, i ? i + 5 : 1), i));
  } else {
    for (let i = 0; i < 7; i++) b.tab.push(column(d.splice(0, i + 1), i));
    b.stock = d;
  }
  return b;
}

const flip = col => { if (col.up >= col.cards.length) col.up = Math.max(0, col.cards.length - 1); };
const fits = (card, f) => f.length ? sameDown(f.at(-1), card) : rank(card) === 0;

// Spider: a finished King-to-Ace run of one suit leaves the table.
function clearRuns(b) {
  for (const col of b.tab) {
    const at = col.cards.length - 13;
    if (at < col.up || rank(col.cards[at]) !== 12) continue;
    if (col.cards.slice(at + 1).every((c, i) => sameDown(c, col.cards[at + i]))) {
      b.runs.push(suit(col.cards[at])); col.cards.splice(at); flip(col);
    }
  }
}

function isWon(v, b) {
  return v.family === 'spider' ? b.runs.length === 8 : b.found.every(f => f.length === 13);
}

// May this pile of cards be picked up together and put on an (maybe empty) column?
function mayStack(v, b, stack, dest, fromCol) {
  const top = dest.cards.at(-1), head = stack[0];
  if (v.family === 'spider') {
    return stack.every((c, i) => !i || sameDown(c, stack[i - 1])) && (top == null || rank(head) === rank(top) - 1);
  }
  if (v.family === 'freecell') {
    if (!stack.every((c, i) => !i || alternate(c, stack[i - 1]))) return false;
    const free = b.cells.filter(c => c == null).length;
    const empty = b.tab.filter((c, i) => !c.cards.length && c !== dest && i !== fromCol).length;
    if (stack.length > (free + 1) * 2 ** empty) return false;
    return top == null || alternate(head, top);
  }
  if (v.family === 'klondike' && !stack.every((c, i) => !i || alternate(c, stack[i - 1]))) return false;
  return top == null ? rank(head) === 12 : alternate(head, top);
}

// from: {pile:'waste'|'tab'|'cell', col?, idx?}   to: {pile:'found'|'tab'|'cell', col?}
function move(v, b, from, to) {
  let stack, remove;
  if (from.pile === 'waste' && b.waste.length) {
    stack = [b.waste.at(-1)]; remove = () => b.waste.pop();
  } else if (from.pile === 'cell' && b.cells[from.col] != null) {
    stack = [b.cells[from.col]]; remove = () => { b.cells[from.col] = null; };
  } else if (from.pile === 'tab') {
    const col = b.tab[from.col];
    if (!col || !Number.isInteger(from.idx) || from.idx < col.up || from.idx >= col.cards.length) return false;
    stack = col.cards.slice(from.idx); remove = () => { col.cards.splice(from.idx); flip(col); };
  } else return false;
  const card = stack[0];
  if (to.pile === 'found') {
    const f = b.found[suit(card)];
    if (v.family === 'spider' || stack.length !== 1 || !fits(card, f)) return false;
    remove(); f.push(card);
  } else if (to.pile === 'cell') {
    if (v.family !== 'freecell' || stack.length !== 1 || b.cells[to.col] !== null) return false;
    remove(); b.cells[to.col] = card;
  } else if (to.pile === 'tab') {
    const dest = b.tab[to.col];
    if (!dest || (from.pile === 'tab' && to.col === from.col)) return false;
    if (!mayStack(v, b, stack, dest, from.pile === 'tab' ? from.col : -1)) return false;
    remove(); dest.cards.push(...stack);
  } else return false;
  if (v.family === 'spider') clearRuns(b);
  b.moves++;
  return true;
}

// The stock button.
function draw(v, b) {
  if (v.family === 'spider') {
    if (!b.stock.length || b.tab.some(c => !c.cards.length)) return false; // every column needs a card first
    for (const col of b.tab) if (b.stock.length) col.cards.push(b.stock.pop());
    clearRuns(b);
  } else if (b.stock.length) {
    for (let i = 0; i < v.turn && b.stock.length; i++) b.waste.push(b.stock.pop());
  } else if (b.waste.length) {
    b.stock = b.waste.reverse(); b.waste = [];
  } else return false;
  b.moves++;
  return true;
}

module.exports = io => {
  const nsp = io.of('/solitaire'), tables = new Map();

  const view = b => ({
    stock: b.stock.length, waste: b.waste.length ? b.waste.at(-1) : null,
    found: b.found.map(f => f.length ? f.at(-1) : null), cells: b.cells, runs: b.runs,
    tab: b.tab.map(col => ({ cards: col.cards.map((c, i) => i >= col.up ? c : -1), up: col.up }))
  });

  function send(t) {
    t.seats.forEach((me, you) => {
      if (!me.id) return;
      nsp.to(me.id).emit('state', {
        code: t.code, phase: t.phase, msg: t.msg, you, winner: t.winner, winSeat: t.winSeat, dealId: t.dealId || 0,
        variant: t.variant, family: VARIANTS[t.variant].family,
        variants: Object.entries(VARIANTS).map(([id, v]) => ({ id, name: v.name, level: v.level })),
        seats: t.seats.map((s, i) => ({ name: s.name, av: s.av, moves: s.board.moves, done: s.board.done, board: i === you ? view(s.board) : null }))
      });
    });
  }

  function checkWin(t, s) {
    if (!isWon(VARIANTS[t.variant], s.board)) return;
    s.board.done = true;
    if (t.phase === 'racing' && t.winner == null) {
      t.winner = s.name; t.winSeat = t.seats.indexOf(s);
      t.phase = 'results'; t.ended = Date.now();
      t.msg = s.name + ' finished first!';
    }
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
        table = { code, seats: [], phase: 'waiting', variant: 'klondike1', msg: 'Pick a game, then start. Up to 4 can race.', winner: null, winSeat: null };
        tables.set(code, table);
      }
      token = m.token.slice(0, 40);
      let s = table.seats.find(x => x.token === token);
      if (!s) {
        if (table.seats.length >= 4 || table.phase === 'racing') return sock.emit('full');
        const av = typeof m.av === 'string' && m.av.length < 9 ? m.av : '😎';
        s = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, board: dealBoard(table.variant) };
        table.seats.push(s);
      } else s.id = sock.id;
      t = table; clearTimeout(t.empty);
      send(t);
    });

    sock.on('variant', key => { // the first player at the table can always switch variants
      if (!me() || me() !== t.seats[0] || !Object.hasOwn(VARIANTS, key)) return;
      const wasRacing = t.phase === 'racing';
      t.variant = key; t.winner = t.winSeat = null; t.ended = 0;
      t.dealId = (t.dealId || 0) + 1;
      for (const s of t.seats) s.board = dealBoard(key);
      t.phase = wasRacing ? 'racing' : 'waiting';
      t.msg = wasRacing ? VARIANTS[key].name + ': go!' : VARIANTS[key].name + ' selected.';
      send(t);
    });

    sock.on('start', () => {
      if (!me() || t.phase === 'racing' || Date.now() - (t.ended || 0) < HOLD) return;
      for (const s of t.seats) s.board = dealBoard(t.variant);
      t.dealId = (t.dealId || 0) + 1;
      t.phase = 'racing'; t.winner = t.winSeat = null; t.msg = VARIANTS[t.variant].name + ': go!';
      send(t);
    });

    sock.on('draw', () => {
      const s = me();
      if (!s || t.phase !== 'racing' || s.board.done) return;
      if (!draw(VARIANTS[t.variant], s.board)) return;
      checkWin(t, s); send(t);
    });

    sock.on('move', d => {
      const s = me();
      if (!s || !d?.from || !d?.to || t.phase !== 'racing' || s.board.done) return;
      if (!move(VARIANTS[t.variant], s.board, d.from, d.to)) return;
      checkWin(t, s); send(t);
    });

    sock.on('disconnect', () => {
      if (!t) return;
      const s = me();
      if (s) s.id = null;
      if (t.seats.every(x => !x.id)) t.empty = setTimeout(() => tables.delete(t.code), 60000);
    });
  });

  return () => [...tables.keys()];
};
Object.assign(module.exports, { VARIANTS, dealBoard, move, draw, isWon });
