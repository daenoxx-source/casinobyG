// Texas Hold'em, in memory only. Server owns the deck, bets and payouts.
const { randomInt } = require('crypto');
const START = 1000, SB = 5, BB = 10;
const NAMES = ['High Card', 'One Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'];
const val = c => (c % 13 === 0 ? 14 : (c % 13) + 1), suit = c => (c / 13) | 0;

function score5(h) {
  const n = {};
  for (const c of h) n[val(c)] = (n[val(c)] || 0) + 1;
  let k = Object.keys(n).map(Number).sort((a, b) => n[b] - n[a] || b - a);
  const flush = h.every(c => suit(c) === suit(h[0]));
  let run = k.length === 5 && k[0] - k[4] === 4;
  if (k.length === 5 && k[0] === 14 && k[1] === 5) { run = true; k = [5, 4, 3, 2, 1]; }
  const cat = run && flush ? 8 : n[k[0]] === 4 ? 7 : n[k[0]] === 3 && n[k[1]] === 2 ? 6 : flush ? 5 : run ? 4 : n[k[0]] === 3 ? 3 : n[k[0]] === 2 && n[k[1]] === 2 ? 2 : n[k[0]] === 2 ? 1 : 0;
  let v = cat;
  for (let i = 0; i < 5; i++) v = v * 15 + (k[i] || 0);
  return v;
}
const cat = v => Math.floor(v / 15 ** 5);
const title = v => (cat(v) === 8 && Math.floor(v / 15 ** 4) % 15 === 14 ? 'Royal Flush' : NAMES[cat(v)]);
function best(c) {
  if (c.length < 5) return 0;
  if (c.length === 5) return score5(c);
  let m = 0;
  for (let i = 0; i < c.length; i++) m = Math.max(m, best(c.filter((_, j) => j !== i)));
  return m;
}
function pots(seats) {
  const out = []; let prev = 0;
  for (const lv of [...new Set(seats.map(s => s.total).filter(Boolean))].sort((a, b) => a - b)) {
    const amount = seats.reduce((t, s) => t + Math.min(s.total, lv) - Math.min(s.total, prev), 0);
    const eligible = [0, 1, 2, 3].filter(i => !seats[i].folded && seats[i].total >= lv);
    if (eligible.length) out.push({ amount, eligible });
    else if (out.length) out[out.length - 1].amount += amount;
    prev = lv;
  }
  return out;
}
const shuffle = d => { for (let i = d.length - 1; i > 0; i--) { const j = randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; };
function equity(hole, board, foes) {
  const rest = [...Array(52).keys()].filter(c => !hole.includes(c) && !board.includes(c));
  let win = 0;
  for (let n = 0; n < 120; n++) {
    const d = shuffle([...rest]), b = [...board, ...d.splice(0, 5 - board.length)], mine = best([...hole, ...b]);
    let top = 0;
    for (let f = 0; f < foes; f++) top = Math.max(top, best([...d.splice(0, 2), ...b]));
    win += mine > top ? 1 : mine === top ? 0.5 : 0;
  }
  return win / 120;
}

module.exports = io => {
  const nsp = io.of('/poker'), tables = new Map();
  const bot = i => ({ name: 'Bot ' + (i + 1), av: '🤖', bot: true, chips: START, hole: [], bet: 0, total: 0, folded: true });
  const can = s => !s.folded && s.chips > 0;
  const wait = (t, ms, fn) => { clearTimeout(t.timer); t.timer = setTimeout(fn, ms); };

  function send(t) {
    const pot = t.seats.reduce((a, s) => a + s.total, 0);
    t.seats.forEach((me, you) => {
      for (const p of [me, me.next]) {
        if (!p || !p.id) continue;
        const seated = p === me, s = me;
        const owe = Math.min(t.cur - s.bet, s.chips);
        const foes = t.seats.filter((x, i) => i !== you && !x.folded).length;
        const hint = seated && s.hole.length === 2 ? {
          rank: t.board.length >= 3 ? title(best([...s.hole, ...t.board])) : (val(s.hole[0]) === val(s.hole[1]) ? 'Pocket Pair' : 'Hole Cards'),
          equity: Math.round(equity(s.hole, t.board, Math.max(1, foes)) * 100)
        } : null;
        nsp.to(p.id).emit('state', {
          code: t.code, you, waiting: !seated, phase: t.phase, board: t.board, pot, button: t.button, turn: t.turn, msg: t.msg, hint,
          legal: seated && t.turn === you ? { owe, min: Math.min(t.cur + t.min, s.bet + s.chips), max: s.bet + s.chips, raise: !s.acted && s.chips > owe && t.seats.some((x, i) => i !== you && can(x)) } : null,
          seats: t.seats.map((x, i) => ({
            name: x.name, av: x.av, bot: x.bot, chips: x.chips, bet: x.bet, status: x.status,
            cards: !x.hole.length ? [] : (i === you && seated) || (t.show && !x.folded) ? x.hole : [-1, -1]
          }))
        });
      }
    });
  }

  function start(t) {
    t.seats = t.seats.map((s, i) => {
      if (s.next) return { ...bot(i), ...s.next, bot: false };
      if (s.gone && Date.now() - s.gone > 60000) return bot(i);
      return s;
    });
    for (const s of t.seats) { if (s.chips <= 0) s.chips = START; Object.assign(s, { hole: [], bet: 0, total: 0, folded: false, acted: false, status: 'Waiting' }); }
    t.deck = shuffle([...Array(52).keys()]); t.board = []; t.show = false; t.msg = ''; t.phase = 'Pre-Flop';
    t.button = (t.button + 1) % 4; t.cur = BB; t.min = BB;
    for (const s of t.seats) s.hole = [t.deck.pop(), t.deck.pop()];
    put(t.seats[(t.button + 1) % 4], SB); put(t.seats[(t.button + 2) % 4], BB);
    next(t, (t.button + 2) % 4);
  }

  function put(s, n) { n = Math.min(n, s.chips); s.chips -= n; s.bet += n; s.total += n; if (!s.chips) s.status = 'All-In'; }

  function next(t, from) {
    if (t.seats.filter(s => !s.folded).length === 1) return end(t);
    const able = t.seats.filter(can);
    for (let k = 1; k <= 4; k++) {
      const i = (from + k) % 4, s = t.seats[i];
      if (!can(s) || (s.acted && s.bet === t.cur)) continue;
      if (able.length === 1 && s.bet >= t.cur) break;
      t.turn = i; s.status = s.bot ? 'Thinking' : 'Your Turn';
      if (s.bot) wait(t, 600 + randomInt(600), () => think(t, i));
      else wait(t, s.gone ? 1000 : 30000, () => act(t, i, s.bet < t.cur ? 'fold' : 'call'));
      return send(t);
    }
    if (t.board.length === 5) return end(t);
    t.board.push(...t.deck.splice(0, t.board.length ? 1 : 3));
    t.phase = { 3: 'Flop', 4: 'Turn', 5: 'River' }[t.board.length];
    t.cur = 0; t.min = BB; t.turn = null;
    for (const s of t.seats) { s.bet = 0; s.acted = false; if (can(s)) s.status = 'Waiting'; }
    if (t.seats.filter(can).length < 2) { send(t); return wait(t, 900, () => next(t, t.button)); }
    next(t, t.button);
  }

  function act(t, i, move, to) {
    if (t.turn !== i) return;
    const s = t.seats[i], owe = t.cur - s.bet;
    if (move === 'allin') { move = s.bet + s.chips > t.cur ? 'raise' : 'call'; to = s.bet + s.chips; }
    if (move === 'fold') { s.folded = true; s.status = 'Folded'; }
    else if (move === 'call') { s.status = owe ? 'Called' : 'Checked'; put(s, owe); }
    else if (move === 'raise') {
      const max = s.bet + s.chips;
      if (s.acted || !Number.isInteger(to) || to > max || to <= t.cur || (to < t.cur + t.min && to !== max)) return;
      s.status = 'Raised'; put(s, to - s.bet);
      if (to - t.cur >= t.min) { t.min = to - t.cur; for (const x of t.seats) x.acted = false; }
      t.cur = to;
    } else return;
    s.acted = true; t.turn = null; next(t, i);
  }

  function think(t, i) {
    const s = t.seats[i], owe = Math.min(t.cur - s.bet, s.chips), pot = t.seats.reduce((a, x) => a + x.total, 0), foes = t.seats.filter((x, j) => j !== i && !x.folded).length;
    let e;
    if (t.level === 'Advanced') e = equity(s.hole, t.board, foes);
    else if (!t.board.length) { const [a, b] = s.hole.map(val); e = a === b ? 0.5 + a / 40 : (a + b) / 50 + (suit(s.hole[0]) === suit(s.hole[1]) ? 0.05 : 0); }
    else e = [0.15, 0.45, 0.65, 0.75, 0.8, 0.85, 0.92, 0.97, 1][cat(best([...s.hole, ...t.board]))];
    if (t.level === 'Easy') e += randomInt(40) / 100 - 0.1;
    const strong = t.level === 'Advanced' ? 1.6 / (foes + 1) : 0.65;
    if (e > 0.9 && randomInt(3) === 0) return act(t, i, 'allin');
    if (!s.acted && e > strong && t.level !== 'Easy' && randomInt(2)) {
      const to = Math.min(s.bet + s.chips, t.cur + Math.max(t.min, pot >> 1));
      if (to > t.cur) return act(t, i, 'raise', to);
    }
    act(t, i, !owe || e > owe / (pot + owe) + 0.05 ? 'call' : 'fold');
  }

  function end(t) {
    t.turn = null; const live = t.seats.filter(s => !s.folded); t.show = live.length > 1;
    const score = t.seats.map(s => (t.show && !s.folded ? best([...s.hole, ...t.board]) : 0)), won = new Set();
    for (const p of pots(t.seats)) {
      const top = Math.max(...p.eligible.map(i => score[i]));
      const w = p.eligible.filter(i => score[i] === top).sort((a, b) => (a - t.button + 3) % 4 - (b - t.button + 3) % 4);
      w.forEach((i, k) => { t.seats[i].chips += Math.floor(p.amount / w.length) + (k < p.amount % w.length ? 1 : 0); if (p.eligible.length > 1 || live.length === 1) won.add(i); });
    }
    t.msg = [...won].map(i => t.seats[i].name + (t.show ? ' (' + title(score[i]) + ')' : '')).join(', ') + ' won';
    for (const i of won) t.seats[i].status = 'Winner';
    for (const s of t.seats) { s.total = 0; s.bet = 0; }
    t.phase = t.show ? 'Showdown' : 'Hand over'; send(t);
    wait(t, +process.env.NEXT || 7000, () => start(t));
  }

  nsp.on('connection', sock => {
    let t, token;
    const find = () => t.seats.findIndex(s => s.token === token || s.next?.token === token);
    sock.on('join', m => {
      if (t || !m || typeof m.token !== 'string' || m.token.length < 8) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return sock.emit('missing');
      let table = tables.get(code);
      if (!table && m.create === false) return sock.emit('missing');
      if (!table) {
        if (tables.size >= 100) return sock.emit('full');
        table = { code, seats: [0, 1, 2, 3].map(bot), board: [], phase: 'Starting soon', button: randomInt(4), turn: null, cur: 0, min: BB, level: ['Easy', 'Advanced'].includes(m.level) ? m.level : 'Normal' };
        tables.set(code, table); wait(table, +process.env.NEXT || 8000, () => start(table));
      }
      token = m.token.slice(0, 40);
      const old = table.seats.map(s => (s.next?.token === token ? s.next : s)).find(s => s.token === token);
      const av = typeof m.av === 'string' && (m.av.length < 9 || (m.av.length < 20000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(m.av))) ? m.av : '😎';
      if (old) { old.id = sock.id; old.gone = 0; clearTimeout(table.empty); }
      else {
        const i = table.seats.findIndex(s => s.bot && !s.next);
        if (i < 0) return sock.emit('full');
        const p = { token, id: sock.id, name: String(m.name || 'Player').slice(0, 12), av, chips: START };
        if (table.phase === 'Starting soon') table.seats[i] = { ...bot(i), ...p, bot: false };
        else table.seats[i].next = p;
        clearTimeout(table.empty);
      }
      t = table; send(t);
    });
    sock.on('move', (m, to) => { if (t) { const i = find(); if (i >= 0 && !t.seats[i].next) act(t, i, m, to); } });
    sock.on('disconnect', () => {
      if (!t) return; const i = find(); if (i < 0) return;
      const s = t.seats[i].next?.token === token ? t.seats[i].next : t.seats[i];
      if (s.id !== sock.id) return;
      s.id = null; s.gone = Date.now();
      if (t.seats.every(x => (x.bot || !x.id) && !x.next?.id)) t.empty = setTimeout(() => { clearTimeout(t.timer); tables.delete(t.code); }, 60000);
    });
  });
};
Object.assign(module.exports, { best, title, pots });
